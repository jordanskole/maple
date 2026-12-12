import path from "node:path";
import { CfnOutput, Duration, RemovalPolicy, Stack, type StackProps } from "aws-cdk-lib";
import * as apigateway from "aws-cdk-lib/aws-apigatewayv2";
import { HttpUserPoolAuthorizer } from "aws-cdk-lib/aws-apigatewayv2-authorizers";
import { HttpLambdaIntegration } from "aws-cdk-lib/aws-apigatewayv2-integrations";
import * as acm from "aws-cdk-lib/aws-certificatemanager";
import type * as cognito from "aws-cdk-lib/aws-cognito";
import * as iam from "aws-cdk-lib/aws-iam";
import { NodejsFunction } from "aws-cdk-lib/aws-lambda-nodejs";
import * as logs from "aws-cdk-lib/aws-logs";
import type { Construct } from "constructs";
import { DATABASE_URL_PARAMETER, nodeFunctionDefaults, readDatabaseUrlStatements, repoRoot } from "./node-function.js";

const teamEntry = path.join(repoRoot, "apps/functions/src/team/lambda.ts");

/**
 * `webUrls`: the web app's URLs, as `IdentityStack` takes them. Only their origins may call the API from a browser.
 * `domain`: the API's own address, with an issued certificate for it in the stack's Region. Without it, AWS's address.
 */
export type ApiStackProps = StackProps & {
  userPool: cognito.UserPool;
  webClient: cognito.UserPoolClient;
  webUrls: string[];
  domain?: { name: string; certificateArn: string };
};

/**
 * The household app's HTTP API: API Gateway verifies the Cognito token, then one Lambda (`apps/functions`) answers.
 */
export class ApiStack extends Stack {
  constructor(scope: Construct, id: string, props: ApiStackProps) {
    super(scope, id, props);
    if (props.domain && !props.domain.certificateArn.startsWith(`arn:aws:acm:${this.region}:`)) {
      throw new Error(`apiCertificateArn must be a certificate in ${this.region}, got "${props.domain.certificateArn}"`);
    }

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
      environment: { USER_POOL_ID: props.userPool.userPoolId, DATABASE_URL_PARAMETER },
    });
    readDatabaseUrlStatements(this).forEach((statement) => team.addToRolePolicy(statement));
    // One action for each call in `cognitoAccountStore` (@maple/identity/aws), on this pool only.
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
        ],
        resources: [props.userPool.userPoolArn],
      }),
    );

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
    // preflight requests, which carry no token.
    const { HttpMethod } = apigateway;
    api.addRoutes({
      path: "/v1/{proxy+}",
      methods: [HttpMethod.GET, HttpMethod.POST, HttpMethod.PUT, HttpMethod.PATCH, HttpMethod.DELETE],
      integration: new HttpLambdaIntegration("TeamIntegration", team),
      authorizer: new HttpUserPoolAuthorizer("Cognito", props.userPool, { userPoolClients: [props.webClient] }),
    });

    // The origin only, for the web app's VITE_API_URL.
    new CfnOutput(this, "ApiUrl", { value: props.domain ? `https://${props.domain.name}` : api.apiEndpoint });
    // What the domain's CNAME record points at.
    if (domainName) new CfnOutput(this, "ApiDomainTarget", { value: domainName.regionalDomainName });
  }
}
