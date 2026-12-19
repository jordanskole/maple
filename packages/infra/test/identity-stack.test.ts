import { App } from "aws-cdk-lib";
import { Match, Template } from "aws-cdk-lib/assertions";
import { describe, expect, it } from "vitest";
import { IdentityStack } from "../lib/identity-stack.js";

const env = { account: "000000000000", region: "us-east-2" };
const app = new App();
const template = Template.fromStack(
  new IdentityStack(app, "TestIdentity", { env, webUrls: ["http://localhost:3000/", "https://maple.example/"] }),
);

describe("IdentityStack", () => {
  it("lets only an admin create accounts", () => {
    template.hasResourceProperties("AWS::Cognito::UserPool", {
      AdminCreateUserConfig: Match.objectLike({ AllowAdminCreateUserOnly: true }),
    });
  });

  it("signs in by a changeable username or email, case-insensitive", () => {
    const pool = Object.values(template.findResources("AWS::Cognito::UserPool"))[0]!;
    expect([...pool.Properties.AliasAttributes].sort()).toEqual(["email", "preferred_username"]);
    expect(pool.Properties.UsernameAttributes).toBeUndefined();
    expect(pool.Properties.UsernameConfiguration).toEqual({ CaseSensitive: false });
  });

  it("keeps the retired matrix_name attribute, which Cognito can never remove", () => {
    const pool = Object.values(template.findResources("AWS::Cognito::UserPool"))[0]!;
    expect(pool.Properties.Schema).toContainEqual(
      expect.objectContaining({
        Name: "matrix_name",
        AttributeDataType: "String",
        Mutable: true,
        // Cognito refuses any change to an existing attribute's constraints, so pin the live ones.
        StringAttributeConstraints: { MaxLength: "64" },
      }),
    );
  });

  it("keeps the user pool when the stack is deleted", () => {
    template.hasResource("AWS::Cognito::UserPool", { DeletionPolicy: "Retain", UpdateReplacePolicy: "Retain" });
  });

  it("gives the web app a public PKCE client with revocation and rotation", () => {
    const client = Object.values(template.findResources("AWS::Cognito::UserPoolClient"))[0]!.Properties;
    expect(client.GenerateSecret ?? false).toBe(false);
    expect(client.AllowedOAuthFlows).toEqual(["code"]);
    expect([...client.AllowedOAuthScopes].sort()).toEqual(["openid", "profile"]);
    expect(client.EnableTokenRevocation).toBe(true);
    expect(client.RefreshTokenRotation).toMatchObject({ Feature: "ENABLED" });
    expect(client.CallbackURLs).toEqual(["http://localhost:3000/", "https://maple.example/"]);
    expect(client.LogoutURLs).toEqual(["http://localhost:3000/", "https://maple.example/"]);
    expect(client.IdTokenValidity).toBe(60);
    expect(client.AccessTokenValidity).toBe(60);
    expect(client.RefreshTokenValidity).toBe(43200);
  });

  it("allows no direct API sign-in flows beyond SRP, and no refresh-token auth (rotation needs it off)", () => {
    const client = Object.values(template.findResources("AWS::Cognito::UserPoolClient"))[0]!.Properties;
    expect(client.ExplicitAuthFlows).toEqual(["ALLOW_USER_SRP_AUTH"]);
  });

  it("wires a 5-second pre token generation trigger on Node 24 arm64", () => {
    template.hasResourceProperties("AWS::Lambda::Function", {
      Timeout: 5,
      Runtime: "nodejs24.x",
      Architectures: ["arm64"],
      Environment: { Variables: Match.objectLike({ DATABASE_URL_PARAMETER: "/maple/runner/database-url" }) },
    });
  });

  it("runs the trigger on event version 2, so app tokens can carry the member", () => {
    template.hasResourceProperties("AWS::Cognito::UserPool", {
      LambdaConfig: { PreTokenGenerationConfig: { LambdaVersion: "V2_0", LambdaArn: Match.anyValue() } },
    });
  });

  it("lets Cognito invoke the trigger, from this pool only", () => {
    const poolId = Object.keys(template.findResources("AWS::Cognito::UserPool"))[0]!;
    const triggerId = Object.keys(template.findResources("AWS::Lambda::Function")).find((id) => id.startsWith("PreTokenGeneration"))!;
    template.hasResourceProperties("AWS::Lambda::Permission", {
      Action: "lambda:InvokeFunction",
      Principal: "cognito-idp.amazonaws.com",
      SourceArn: { "Fn::GetAtt": [poolId, "Arn"] },
      FunctionName: { "Fn::GetAtt": [triggerId, "Arn"] },
    });
    template.hasResourceProperties("AWS::Cognito::UserPool", {
      LambdaConfig: { PreTokenGenerationConfig: { LambdaArn: { "Fn::GetAtt": [triggerId, "Arn"] } } },
    });
  });

  it("has one resource server, maple, with the one scope api", () => {
    template.resourceCountIs("AWS::Cognito::UserPoolResourceServer", 1);
    template.hasResourceProperties("AWS::Cognito::UserPoolResourceServer", {
      Identifier: "maple",
      Scopes: [{ ScopeName: "api", ScopeDescription: Match.anyValue() }],
    });
  });

  it("exports what the web app and scripts need", () => {
    for (const name of ["UserPoolId", "UserPoolClientId", "HostedDomainUrl", "Issuer"]) {
      template.hasOutput(name, Match.anyValue());
    }
  });
});
