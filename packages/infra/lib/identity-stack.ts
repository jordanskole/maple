import path from "node:path";
import { CfnOutput, Duration, RemovalPolicy, Stack, type StackProps } from "aws-cdk-lib";
import * as cognito from "aws-cdk-lib/aws-cognito";
import { NodejsFunction } from "aws-cdk-lib/aws-lambda-nodejs";
import * as logs from "aws-cdk-lib/aws-logs";
import type { Construct } from "constructs";
import { DATABASE_URL_PARAMETER, nodeFunctionDefaults, readDatabaseUrlStatements, repoRoot } from "./node-function.js";

const triggerEntry = path.join(repoRoot, "packages/identity/src/aws/pre-token-generation.ts");

/** `webUrls`: the web app's origins (with trailing slash), used as callback and sign-out URLs. */
export type IdentityStackProps = StackProps & { webUrls: string[] };

/**
 * Who people are: one Cognito user pool, a hosted sign-in page, the web app's client,
 * and a trigger that puts the linked member into the web app's ID token, or into a connected app's access token.
 *
 * The pool's sign-in settings cannot change after creation, and every IdentityLink is
 * keyed on this pool's `sub`: the pool is retained, never replaced.
 */
export class IdentityStack extends Stack {
  readonly userPool: cognito.UserPool;
  readonly webClient: cognito.UserPoolClient;

  constructor(scope: Construct, id: string, props: IdentityStackProps) {
    super(scope, id, props);

    const trigger = new NodejsFunction(this, "PreTokenGeneration", {
      entry: triggerEntry,
      handler: "handler",
      ...nodeFunctionDefaults,
      memorySize: 512,
      // Cognito waits about 5 seconds for a trigger.
      timeout: Duration.seconds(5),
      logGroup: new logs.LogGroup(this, "PreTokenGenerationLogs", {
        retention: logs.RetentionDays.ONE_WEEK,
        removalPolicy: RemovalPolicy.DESTROY,
      }),
      environment: { DATABASE_URL_PARAMETER },
    });
    readDatabaseUrlStatements(this).forEach((statement) => trigger.addToRolePolicy(statement));

    const pool = new cognito.UserPool(this, "UserPool", {
      featurePlan: cognito.FeaturePlan.ESSENTIALS,
      selfSignUpEnabled: false,
      // Fixed at creation: a changeable username (preferred_username) or an email; the
      // Cognito username itself is a generated UUID nobody types.
      signInAliases: { username: true, preferredUsername: true, email: true },
      signInCaseSensitive: false,
      accountRecovery: cognito.AccountRecovery.NONE,
      // Retired: added for Matrix sign-in, which was dropped. Cognito can never remove a
      // custom attribute, so a deploy that leaves it out fails. Nothing reads or writes it.
      customAttributes: { matrix_name: new cognito.StringAttribute({ mutable: true, maxLen: 64 }) },
      removalPolicy: RemovalPolicy.RETAIN,
    });

    // Event version 2 puts the member into access tokens too, which is all a connected app gets (it has no ID token).
    pool.addTrigger(cognito.UserPoolOperation.PRE_TOKEN_GENERATION_CONFIG, trigger, cognito.LambdaVersion.V2_0);

    // The one scope (`maple/api`) every connected app's client asks for. The web client doesn't use it.
    pool.addResourceServer("MapleApi", {
      identifier: "maple",
      scopes: [new cognito.ResourceServerScope({ scopeName: "api", scopeDescription: "Act in Maple for a person who allowed the app" })],
    });

    const domain = pool.addDomain("Domain", {
      cognitoDomain: { domainPrefix: `maple-${this.account}` },
      managedLoginVersion: cognito.ManagedLoginVersion.NEWER_MANAGED_LOGIN,
    });

    const client = pool.addClient("Web", {
      generateSecret: false,
      authFlows: { userSrp: true },
      oAuth: {
        flows: { authorizationCodeGrant: true },
        scopes: [cognito.OAuthScope.OPENID, cognito.OAuthScope.PROFILE],
        callbackUrls: props.webUrls,
        logoutUrls: props.webUrls,
      },
      enableTokenRevocation: true,
      refreshTokenRotationGracePeriod: Duration.seconds(10),
      idTokenValidity: Duration.hours(1),
      accessTokenValidity: Duration.hours(1),
      refreshTokenValidity: Duration.days(30),
      preventUserExistenceErrors: true,
    });

    // Sign-in is the hosted page's code grant. CDK adds ALLOW_REFRESH_TOKEN_AUTH to any explicit
    // flows, but refresh-token rotation needs it off (refresh goes through the token endpoint),
    // so pin the list: SRP only, which still passes every token through the trigger.
    (client.node.defaultChild as cognito.CfnUserPoolClient).addPropertyOverride("ExplicitAuthFlows", ["ALLOW_USER_SRP_AUTH"]);

    new cognito.CfnManagedLoginBranding(this, "Branding", {
      userPoolId: pool.userPoolId,
      clientId: client.userPoolClientId,
      useCognitoProvidedValues: true,
    });

    this.userPool = pool;
    this.webClient = client;

    new CfnOutput(this, "UserPoolId", { value: pool.userPoolId });
    new CfnOutput(this, "UserPoolClientId", { value: client.userPoolClientId });
    new CfnOutput(this, "HostedDomainUrl", { value: domain.baseUrl() });
    new CfnOutput(this, "Issuer", { value: `https://cognito-idp.${this.region}.amazonaws.com/${pool.userPoolId}` });
  }
}
