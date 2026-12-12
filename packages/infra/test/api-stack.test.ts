import { App } from "aws-cdk-lib";
import { Template } from "aws-cdk-lib/assertions";
import { describe, expect, it } from "vitest";
import { ApiStack } from "../lib/api-stack.js";
import { IdentityStack } from "../lib/identity-stack.js";

const env = { account: "000000000000", region: "us-east-2" };
const webUrls = ["http://localhost:3000/", "https://maple.example/"];
const app = new App();
const identity = new IdentityStack(app, "TestIdentity", { env, webUrls });
const template = Template.fromStack(
  new ApiStack(app, "TestApi", { env, webUrls, userPool: identity.userPool, webClient: identity.webClient }),
);
const identityTemplate = Template.fromStack(identity);

/** The properties of the only resource of this type. */
function only(type: string) {
  const found = Object.values(template.findResources(type));
  expect(found).toHaveLength(1);
  return found[0]!.Properties;
}

/** What an `Fn::ImportValue` of the identity stack points at there. */
function imported(value: { "Fn::ImportValue": string }): unknown {
  const output = Object.values(identityTemplate.findOutputs("*")).find((o) => o.Export?.Name === value["Fn::ImportValue"]);
  return output?.Value;
}
const idOf = (type: string) => Object.keys(identityTemplate.findResources(type))[0]!;

describe("ApiStack", () => {
  it("puts the JWT authorizer on every route", () => {
    const routes = Object.values(template.findResources("AWS::ApiGatewayV2::Route")).map((route) => route.Properties);
    // Exactly these: an OPTIONS, ANY or $default route would put preflight requests behind the authorizer.
    expect(routes.map((route) => route.RouteKey).sort()).toEqual(
      ["DELETE", "GET", "PATCH", "POST", "PUT"].map((method) => `${method} /v1/{proxy+}`),
    );
    const authorizerId = Object.keys(template.findResources("AWS::ApiGatewayV2::Authorizer"))[0];
    for (const route of routes) {
      expect(route.AuthorizationType).toBe("JWT");
      expect(route.AuthorizerId).toEqual({ Ref: authorizerId });
    }
  });

  it("accepts only this pool's web client", () => {
    const authorizer = only("AWS::ApiGatewayV2::Authorizer");
    expect(authorizer.AuthorizerType).toBe("JWT");
    expect(authorizer.IdentitySource).toEqual(["$request.header.Authorization"]);

    const { Issuer, Audience } = authorizer.JwtConfiguration;
    const [separator, [host, poolId]] = Issuer["Fn::Join"];
    expect(separator).toBe("");
    expect(host).toBe("https://cognito-idp.us-east-2.amazonaws.com/");
    expect(imported(poolId)).toEqual({ Ref: idOf("AWS::Cognito::UserPool") });

    expect(Audience).toHaveLength(1);
    expect(imported(Audience[0])).toEqual({ Ref: idOf("AWS::Cognito::UserPoolClient") });
  });

  it("allows Cognito access on this pool only", () => {
    const { Statement } = only("AWS::IAM::Policy").PolicyDocument;
    const actionsOf = (statement: { Action: string | string[] }) => [statement.Action].flat();
    const cognito = Statement.filter((s: { Action: string | string[] }) => actionsOf(s).some((a) => !/^(ssm|kms):/.test(a)));
    expect(cognito).toHaveLength(1);
    expect(cognito[0].Effect).toBe("Allow");
    expect(actionsOf(cognito[0]).sort()).toEqual([
      "cognito-idp:AdminCreateUser",
      "cognito-idp:AdminDisableUser",
      "cognito-idp:AdminEnableUser",
      "cognito-idp:AdminSetUserPassword",
      "cognito-idp:AdminUpdateUserAttributes",
      "cognito-idp:AdminUserGlobalSignOut",
      "cognito-idp:ListUsers",
    ]);
    expect(imported(cognito[0].Resource)).toEqual({ "Fn::GetAtt": [idOf("AWS::Cognito::UserPool"), "Arn"] });
  });

  it("may otherwise only read the database URL", () => {
    const { Statement } = only("AWS::IAM::Policy").PolicyDocument;
    expect(Statement).toHaveLength(3);
    expect(Statement).toContainEqual({
      Action: "ssm:GetParameter",
      Effect: "Allow",
      Resource: { "Fn::Join": ["", ["arn:", { Ref: "AWS::Partition" }, ":ssm:us-east-2:000000000000:parameter/maple/runner/database-url"]] },
    });
    expect(Statement).toContainEqual({
      Action: "kms:Decrypt",
      Effect: "Allow",
      Resource: "*",
      Condition: { StringEquals: { "kms:ViaService": "ssm.us-east-2.amazonaws.com" } },
    });
  });

  it("allows CORS only from the web origins", () => {
    // Browsers send an Origin without the trailing slash Cognito's URLs carry.
    expect(only("AWS::ApiGatewayV2::Api").CorsConfiguration).toEqual({
      AllowOrigins: ["http://localhost:3000", "https://maple.example"],
      AllowHeaders: ["authorization", "content-type"],
      AllowMethods: ["GET", "POST", "PUT", "PATCH", "DELETE"],
    });
  });

  it("throttles the stage", () => {
    expect(only("AWS::ApiGatewayV2::Stage")).toMatchObject({
      StageName: "$default",
      AutoDeploy: true,
      DefaultRouteSettings: { ThrottlingRateLimit: 10, ThrottlingBurstLimit: 20 },
    });
  });

  it("runs one function on Node 24 arm64, with only the pool id and the parameter's name in its environment", () => {
    const fn = only("AWS::Lambda::Function");
    expect(fn).toMatchObject({ Runtime: "nodejs24.x", Architectures: ["arm64"], MemorySize: 512, Timeout: 15 });
    const { USER_POOL_ID, ...rest } = fn.Environment.Variables;
    expect(imported(USER_POOL_ID)).toEqual({ Ref: idOf("AWS::Cognito::UserPool") });
    expect(rest).toEqual({ DATABASE_URL_PARAMETER: "/maple/runner/database-url" });
  });

  it("keeps logs for one week", () => {
    expect(only("AWS::Logs::LogGroup").RetentionInDays).toBe(7);
  });

  it("outputs ApiUrl", () => {
    // The API's endpoint attribute is the origin: no stage path and no trailing slash.
    const apiId = Object.keys(template.findResources("AWS::ApiGatewayV2::Api"))[0];
    template.hasOutput("ApiUrl", { Value: { "Fn::GetAtt": [apiId, "ApiEndpoint"] } });
    expect(Object.keys(template.findOutputs("*"))).toEqual(["ApiUrl"]);
  });

  describe("with its own domain", () => {
    const certificateArn = "arn:aws:acm:us-east-2:000000000000:certificate/11111111-2222-3333-4444-555555555555";
    const withDomain = (arn: string) => {
      const app = new App();
      const { userPool, webClient } = new IdentityStack(app, "Identity", { env, webUrls });
      const domain = { name: "api.maple.example", certificateArn: arn };
      return Template.fromStack(new ApiStack(app, "Api", { env, webUrls, userPool, webClient, domain }));
    };

    it("maps the domain to the throttled stage, and outputs it as ApiUrl", () => {
      const own = withDomain(certificateArn);
      own.hasResourceProperties("AWS::ApiGatewayV2::DomainName", {
        DomainName: "api.maple.example",
        DomainNameConfigurations: [{ CertificateArn: certificateArn, EndpointType: "REGIONAL" }],
      });
      own.hasResourceProperties("AWS::ApiGatewayV2::ApiMapping", { Stage: "$default" });
      own.hasOutput("ApiUrl", { Value: "https://api.maple.example" });
      expect(Object.keys(own.findOutputs("*")).sort()).toEqual(["ApiDomainTarget", "ApiUrl"]);
    });

    it("refuses a certificate in another Region", () => {
      expect(() => withDomain(certificateArn.replace("us-east-2", "us-east-1"))).toThrow(/us-east-2/);
    });
  });
});
