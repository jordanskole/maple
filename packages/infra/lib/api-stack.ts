import path from "node:path";
import { CfnOutput, Duration, RemovalPolicy, Stack, type StackProps } from "aws-cdk-lib";
import * as apigateway from "aws-cdk-lib/aws-apigatewayv2";
import { HttpLambdaIntegration } from "aws-cdk-lib/aws-apigatewayv2-integrations";
import * as acm from "aws-cdk-lib/aws-certificatemanager";
import type * as cognito from "aws-cdk-lib/aws-cognito";
import * as iam from "aws-cdk-lib/aws-iam";
import { NodejsFunction } from "aws-cdk-lib/aws-lambda-nodejs";
import * as logs from "aws-cdk-lib/aws-logs";
import type { Construct } from "constructs";
import {
  CHAT_EVENTS_PREFIX,
  DATABASE_URL_PARAMETER,
  duckDbBundling,
  GOOGLE_CLIENT_PARAMETER,
  memberSecretsStatements,
  nodeFunctionDefaults,
  readDatabaseUrlStatements,
  readParameterStatements,
  repoRoot,
  RUN_RECORDS_PREFIX,
} from "./node-function.js";
import type { RunnerStack } from "./runner-stack.js";

const teamEntry = path.join(repoRoot, "apps/functions/src/team/lambda.ts");
const runsEntry = path.join(repoRoot, "apps/functions/src/automations/runs-lambda.ts");
const chatEntry = path.join(repoRoot, "apps/functions/src/chat/lambda.ts");

/**
 * `webUrls`: the web app's URLs, as `IdentityStack` takes them. Only their origins may call the API from a browser.
 * `domain`: the API's own address, with an issued certificate for it in the stack's Region. Without it, AWS's address.
 * `runner`: what the automations routes use from the runner's stack.
 */
export type ApiStackProps = StackProps & {
  userPool: cognito.UserPool;
  webClient: cognito.UserPoolClient;
  webUrls: string[];
  runner: Pick<RunnerStack, "datasets" | "starter" | "scheduleGroup" | "schedulerRole">;
  domain?: { name: string; certificateArn: string };
};

/**
 * The household app's HTTP API: API Gateway passes every request on, and a Lambda from `apps/functions` checks the
 * Cognito token itself (the web app's or a connected app's) and answers: one for the run log and one for chat, which need
 * DuckDB, and one for everything else.
 */
export class ApiStack extends Stack {
  constructor(scope: Construct, id: string, props: ApiStackProps) {
    super(scope, id, props);
    if (props.domain && !props.domain.certificateArn.startsWith(`arn:aws:acm:${this.region}:`)) {
      throw new Error(`apiCertificateArn must be a certificate in ${this.region}, got "${props.domain.certificateArn}"`);
    }

    // Every Lambda checks tokens itself (`apps/functions/src/shared/lambda.ts`), and it is the only check: without both ids each request is a 500.
    const tokenCheck = { USER_POOL_ID: props.userPool.userPoolId, WEB_CLIENT_ID: props.webClient.userPoolClientId };

    const { datasets, starter, scheduleGroup, schedulerRole } = props.runner;

    const team = new NodejsFunction(this, "Team", {
      entry: teamEntry,
      handler: "handler",
      ...nodeFunctionDefaults,
      memorySize: 512,
      timeout: Duration.seconds(15),
      logGroup: new logs.LogGroup(this, "TeamLogs", {
        retention: logs.RetentionDays.ONE_WEEK,
        removalPolicy: RemovalPolicy.DESTROY,
      }),
      environment: {
        ...tokenCheck,
        DATABASE_URL_PARAMETER,
        WEB_URLS: props.webUrls.join(","),
        SCHEDULE_GROUP: scheduleGroup.scheduleGroupName,
        STARTER_ARN: starter.functionArn,
        SCHEDULER_ROLE_ARN: schedulerRole.roleArn,
      },
    });
    readDatabaseUrlStatements(this).forEach((statement) => team.addToRolePolicy(statement));
    // Connecting a Gmail mailbox: its token is a member secret (written, read, deleted), and the Google client is read.
    memberSecretsStatements(this, ["ssm:GetParameter", "ssm:PutParameter", "ssm:DeleteParameter"]).forEach((statement) => team.addToRolePolicy(statement));
    readParameterStatements(this, GOOGLE_CLIENT_PARAMETER).forEach((statement) => team.addToRolePolicy(statement));
    // Switching an automation on or off: its schedule, in the runner's group only, running as the one role.
    team.addToRolePolicy(
      new iam.PolicyStatement({
        actions: ["scheduler:CreateSchedule", "scheduler:UpdateSchedule", "scheduler:DeleteSchedule"],
        resources: [this.formatArn({ service: "scheduler", resource: "schedule", resourceName: `${scheduleGroup.scheduleGroupName}/*` })],
      }),
    );
    team.addToRolePolicy(
      new iam.PolicyStatement({
        actions: ["iam:PassRole"],
        resources: [schedulerRole.roleArn],
        conditions: { StringEquals: { "iam:PassedToService": "scheduler.amazonaws.com" } },
      }),
    );
    // "Run now".
    team.addToRolePolicy(new iam.PolicyStatement({ actions: ["lambda:InvokeFunction"], resources: [starter.functionArn] }));
    // One action for each call in `cognitoAccountStore` and `cognitoAppClientStore` (@maple/identity/aws), on this pool only.
    team.addToRolePolicy(
      new iam.PolicyStatement({
        actions: [
          "cognito-idp:ListUsers",
          "cognito-idp:AdminCreateUser",
          "cognito-idp:AdminSetUserPassword",
          "cognito-idp:AdminUpdateUserAttributes",
          "cognito-idp:AdminDisableUser",
          "cognito-idp:AdminEnableUser",
          "cognito-idp:AdminUserGlobalSignOut",
          "cognito-idp:CreateUserPoolClient",
          "cognito-idp:DeleteUserPoolClient",
          "cognito-idp:CreateManagedLoginBranding",
        ],
        resources: [props.userPool.userPoolArn],
      }),
    );

    // The two that read datasets: DuckDB, the database URL and the datasets bucket, limited to their own prefix.
    const datasetsFunction = (id: string, entry: string, prefix: string, objectActions: string[]) => {
      const fn = new NodejsFunction(this, id, {
        entry,
        handler: "handler",
        ...nodeFunctionDefaults,
        bundling: duckDbBundling,
        memorySize: 1024,
        timeout: Duration.seconds(25),
        logGroup: new logs.LogGroup(this, `${id}Logs`, {
          retention: logs.RetentionDays.ONE_WEEK,
          removalPolicy: RemovalPolicy.DESTROY,
        }),
        environment: { ...tokenCheck, DATABASE_URL_PARAMETER, DATASETS_BUCKET: datasets.bucketName },
      });
      readDatabaseUrlStatements(this).forEach((statement) => fn.addToRolePolicy(statement));
      fn.addToRolePolicy(
        new iam.PolicyStatement({
          actions: ["s3:ListBucket"],
          resources: [datasets.bucketArn],
          conditions: { StringLike: { "s3:prefix": `${prefix}*` } },
        }),
      );
      fn.addToRolePolicy(new iam.PolicyStatement({ actions: objectActions, resources: [datasets.arnForObjects(`${prefix}*`)] }));
      return fn;
    };
    const runs = datasetsFunction("Runs", runsEntry, RUN_RECORDS_PREFIX, ["s3:GetObject"]);
    // Chat keeps its own events: it writes them too.
    const chat = datasetsFunction("Chat", chatEntry, CHAT_EVENTS_PREFIX, ["s3:GetObject", "s3:PutObject"]);

    const { GET, POST, PUT, PATCH, DELETE } = apigateway.CorsHttpMethod;
    const api = new apigateway.HttpApi(this, "Api", {
      apiName: "MapleApi",
      createDefaultStage: false, // created below, with a throttle
      corsPreflight: {
        // A browser's Origin has no trailing slash.
        allowOrigins: props.webUrls.map((url) => new URL(url).origin),
        allowHeaders: ["authorization", "content-type"],
        allowMethods: [GET, POST, PUT, PATCH, DELETE],
      },
    });
    const domainName =
      props.domain &&
      new apigateway.DomainName(this, "Domain", {
        domainName: props.domain.name,
        certificate: acm.Certificate.fromCertificateArn(this, "Certificate", props.domain.certificateArn),
      });
    api.addStage("DefaultStage", {
      autoDeploy: true,
      throttle: { rateLimit: 10, burstLimit: 20 },
      domainMapping: domainName && { domainName },
    });

    // The five methods, never ANY or $default: those would also catch OPTIONS, and API Gateway could no longer answer
    // preflight requests, which carry no token. The routes have no authorizer: each Lambda checks the token itself.
    const { HttpMethod } = apigateway;
    api.addRoutes({
      path: "/v1/{proxy+}",
      methods: [HttpMethod.GET, HttpMethod.POST, HttpMethod.PUT, HttpMethod.PATCH, HttpMethod.DELETE],
      integration: new HttpLambdaIntegration("TeamIntegration", team),
    });
    // API Gateway prefers the more specific route.
    api.addRoutes({
      path: "/v1/automations/{id}/runs",
      methods: [HttpMethod.GET],
      integration: new HttpLambdaIntegration("RunsIntegration", runs),
    });
    api.addRoutes({
      path: "/v1/chat/{proxy+}",
      methods: [HttpMethod.GET, HttpMethod.POST, HttpMethod.PUT],
      integration: new HttpLambdaIntegration("ChatIntegration", chat),
    });

    // The origin only, for the web app's VITE_API_URL.
    new CfnOutput(this, "ApiUrl", { value: props.domain ? `https://${props.domain.name}` : api.apiEndpoint });
    // What the domain's CNAME record points at.
    if (domainName) new CfnOutput(this, "ApiDomainTarget", { value: domainName.regionalDomainName });
  }
}
