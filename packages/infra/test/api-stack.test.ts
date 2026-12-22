import { CHAT_EVENTS_PREFIX } from "@maple/datasets";
import { GOOGLE_CLIENT_PARAMETER, mailboxTokenName } from "@maple/gmail";
import { Template } from "aws-cdk-lib/assertions";
import { describe, expect, it } from "vitest";
import { ApiStack } from "../lib/api-stack.js";
import { CHAT_EVENTS_PREFIX as INFRA_CHAT_EVENTS_PREFIX, GOOGLE_CLIENT_PARAMETER as INFRA_GOOGLE_CLIENT_PARAMETER, MEMBER_SECRETS_PREFIX } from "../lib/node-function.js";
import { IdentityStack } from "../lib/identity-stack.js";
import { RunnerStack } from "../lib/runner-stack.js";
import { statementsFor, unbundledApp } from "./helpers.js";

const env = { account: "000000000000", region: "us-east-2" };
const webUrls = ["http://localhost:3000/", "https://maple.example/"];
const app = unbundledApp();
const identity = new IdentityStack(app, "TestIdentity", { env, webUrls });
const runner = new RunnerStack(app, "TestRunner", { env, timerEnabled: false });
const template = Template.fromStack(
  new ApiStack(app, "TestApi", { env, webUrls, userPool: identity.userPool, webClient: identity.webClient, runner }),
);
const identityTemplate = Template.fromStack(identity);
const runnerTemplate = Template.fromStack(runner);

/** The properties of the only resource of this type. */
function only(type: string) {
  const found = Object.values(template.findResources(type));
  expect(found).toHaveLength(1);
  return found[0]!.Properties;
}

/** The function whose construct is named `name`. */
function fn(name: string) {
  const found = Object.entries(template.findResources("AWS::Lambda::Function")).filter(([id]) => id.startsWith(name));
  expect(found).toHaveLength(1);
  return found[0]![1].Properties;
}

/** What an `Fn::ImportValue` points at in the stack it comes from. */
function imported(value: { "Fn::ImportValue": string }): unknown {
  const output = [identityTemplate, runnerTemplate].flatMap((t) => Object.values(t.findOutputs("*"))).find((o) => o.Export?.Name === value["Fn::ImportValue"]);
  return output?.Value;
}
const webClientId = () => Object.keys(identityTemplate.findResources("AWS::Cognito::UserPoolClient"))[0]!;
const idOf = (type: string) => Object.keys(identityTemplate.findResources(type))[0]!;
const runnerId = (type: string, name: string) => Object.keys(runnerTemplate.findResources(type)).find((id) => id.startsWith(name))!;

/** A function's environment without the two ids every API function has (checked on their own). */
function withoutTokenCheck(name: string) {
  const { USER_POOL_ID: _pool, WEB_CLIENT_ID: _client, ...rest } = fn(name).Environment.Variables;
  return rest;
}

const readsTheDatabaseUrl = [
  {
    actions: ["ssm:GetParameter"],
    resource: { "Fn::Join": ["", ["arn:", { Ref: "AWS::Partition" }, ":ssm:us-east-2:000000000000:parameter/maple/runner/database-url"]] },
  },
  { actions: ["kms:Decrypt"], resource: "*", condition: { StringEquals: { "kms:ViaService": "ssm.us-east-2.amazonaws.com" } } },
];

it("keeps chat events where @maple/datasets does", () => {
  expect(INFRA_CHAT_EVENTS_PREFIX).toBe(CHAT_EVENTS_PREFIX);
});

it("keeps Gmail's secrets where @maple/gmail does", () => {
  expect(INFRA_GOOGLE_CLIENT_PARAMETER).toBe(GOOGLE_CLIENT_PARAMETER);
  expect(mailboxTokenName("m", "b").startsWith(MEMBER_SECRETS_PREFIX)).toBe(true);
});

const parameterArn = (name: string) => ({ "Fn::Join": ["", ["arn:", { Ref: "AWS::Partition" }, `:ssm:us-east-2:000000000000:parameter${name}`]] });
const ssmActions = (statements: ReturnType<typeof statementsFor>) =>
  statements.filter(({ actions }) => actions.some((a) => a.startsWith("ssm:")));

describe("Gmail's secrets", () => {
  it("only the API's main Lambda and the reactor can read member secrets, and only the API can write them", () => {
    const members = parameterArn("/maple/members/*");
    const google = parameterArn(GOOGLE_CLIENT_PARAMETER);
    const forSecrets = (statements: ReturnType<typeof statementsFor>) =>
      ssmActions(statements).filter(({ resource }) => JSON.stringify(resource) !== JSON.stringify(parameterArn("/maple/runner/database-url")));
    expect(forSecrets(statementsFor(template, "Team"))).toEqual([
      { actions: ["ssm:GetParameter", "ssm:PutParameter", "ssm:DeleteParameter"], resource: members },
      { actions: ["ssm:GetParameter"], resource: google },
    ]);
    expect(statementsFor(template, "Team")).toContainEqual({
      actions: ["kms:Decrypt", "kms:Encrypt", "kms:GenerateDataKey"],
      resource: "*",
      condition: { StringEquals: { "kms:ViaService": "ssm.us-east-2.amazonaws.com" } },
    });
    expect(forSecrets(statementsFor(runnerTemplate, "Reactor"))).toEqual([
      { actions: ["ssm:GetParameter"], resource: members },
      { actions: ["ssm:GetParameter"], resource: google },
    ]);
    for (const name of ["Runs", "Chat"]) expect(forSecrets(statementsFor(template, name))).toEqual([]);
    for (const name of ["Dispatcher", "Starter"]) expect(forSecrets(statementsFor(runnerTemplate, name))).toEqual([]);
  });

  it("the API gets the web URLs", () => {
    expect(withoutTokenCheck("Team").WEB_URLS).toBe(webUrls.join(","));
    for (const name of ["Runs", "Chat"]) expect(withoutTokenCheck(name)).not.toHaveProperty("WEB_URLS");
  });
});

describe("ApiStack", () => {
  it("leaves the token check to the functions", () => {
    const routes = Object.values(template.findResources("AWS::ApiGatewayV2::Route")).map((route) => route.Properties);
    // Exactly these: an OPTIONS, ANY or $default route would catch the preflight requests API Gateway answers itself.
    expect(routes.map((route) => route.RouteKey).sort()).toEqual(
      [
        ...["DELETE", "GET", "PATCH", "POST", "PUT"].map((method) => `${method} /v1/{proxy+}`),
        "GET /v1/automations/{id}/runs",
        ...["GET", "POST", "PUT"].map((method) => `${method} /v1/chat/{proxy+}`),
      ].sort(),
    );
    expect(template.findResources("AWS::ApiGatewayV2::Authorizer")).toEqual({});
    for (const route of routes) expect(route.AuthorizationType).toBe("NONE");

    // With the gateway not checking, a function without both ids would answer without checking anything, or fail every
    // request. Follow each route to its integration and on to the function, so a new route can't skip this.
    const integrations = template.findResources("AWS::ApiGatewayV2::Integration");
    const functions = template.findResources("AWS::Lambda::Function");
    for (const route of routes) {
      const integration = integrations[route.Target["Fn::Join"][1][1].Ref]!;
      const behind = functions[integration.Properties.IntegrationUri["Fn::GetAtt"][0]]!;
      const { USER_POOL_ID, WEB_CLIENT_ID } = behind.Properties.Environment.Variables;
      expect(imported(USER_POOL_ID), route.RouteKey).toEqual({ Ref: idOf("AWS::Cognito::UserPool") });
      expect(imported(WEB_CLIENT_ID), route.RouteKey).toEqual({ Ref: webClientId() });
    }
  });

  it("sends the run log to its own function", () => {
    const integrations = template.findResources("AWS::ApiGatewayV2::Integration");
    const targetOf = (key: string) => {
      const route = Object.values(template.findResources("AWS::ApiGatewayV2::Route")).find((r) => r.Properties.RouteKey === key)!;
      const id = route.Properties.Target["Fn::Join"][1][1].Ref;
      return integrations[id]!.Properties.IntegrationUri["Fn::GetAtt"][0];
    };
    expect(targetOf("GET /v1/automations/{id}/runs")).toMatch(/^Runs/);
    expect(targetOf("GET /v1/{proxy+}")).toMatch(/^Team/);
  });

  it("sends chat to its own function", () => {
    const integrations = template.findResources("AWS::ApiGatewayV2::Integration");
    for (const method of ["GET", "POST", "PUT"]) {
      const route = Object.values(template.findResources("AWS::ApiGatewayV2::Route")).find((r) => r.Properties.RouteKey === `${method} /v1/chat/{proxy+}`)!;
      const id = route.Properties.Target["Fn::Join"][1][1].Ref;
      expect(integrations[id]!.Properties.IntegrationUri["Fn::GetAtt"][0]).toMatch(/^Chat/);
    }
  });

  describe("what the API's function may do", () => {
    const statements = statementsFor(template, "Team");
    const allows = (service: string) => statements.filter(({ actions }) => actions.some((action) => action.startsWith(`${service}:`)));

    it("is Cognito, the database URL, schedules, their role, the starter and Gmail secrets, and nothing else", () => {
      expect(statements).toHaveLength(9);
      for (const statement of readsTheDatabaseUrl) expect(statements).toContainEqual(statement);
    });

    it("limits Cognito to this pool", () => {
      const [cognito] = allows("cognito-idp");
      expect(cognito!.actions.sort()).toEqual([
        "cognito-idp:AdminCreateUser",
        "cognito-idp:AdminDisableUser",
        "cognito-idp:AdminEnableUser",
        "cognito-idp:AdminSetUserPassword",
        "cognito-idp:AdminUpdateUserAttributes",
        "cognito-idp:AdminUserGlobalSignOut",
        "cognito-idp:CreateManagedLoginBranding",
        "cognito-idp:CreateUserPoolClient",
        "cognito-idp:DeleteUserPoolClient",
        "cognito-idp:ListUsers",
      ]);
      expect(Object.keys(cognito!.resource as object)).toEqual(["Fn::ImportValue"]);
      expect(imported(cognito!.resource as never)).toEqual({ "Fn::GetAtt": [idOf("AWS::Cognito::UserPool"), "Arn"] });
    });

    it("limits schedules to the runner's group", () => {
      const [schedules] = allows("scheduler");
      expect(schedules!.actions.sort()).toEqual(["scheduler:CreateSchedule", "scheduler:DeleteSchedule", "scheduler:UpdateSchedule"]);
      const [group] = Object.values(runnerTemplate.findResources("AWS::Scheduler::ScheduleGroup"));
      const name = group!.Properties.Name as string;
      expect(name).toBeTruthy();
      expect(schedules!.resource).toEqual({
        "Fn::Join": ["", ["arn:", { Ref: "AWS::Partition" }, `:scheduler:us-east-2:000000000000:schedule/${name}/*`]],
      });
      expect(fn("Team").Environment.Variables.SCHEDULE_GROUP).toBe(name);
    });

    it("passes only the scheduler's role, and only to Scheduler", () => {
      const [pass] = allows("iam");
      expect(pass).toMatchObject({ actions: ["iam:PassRole"], condition: { StringEquals: { "iam:PassedToService": "scheduler.amazonaws.com" } } });
      expect(imported(pass!.resource as never)).toEqual({ "Fn::GetAtt": [runnerId("AWS::IAM::Role", "SchedulerRole"), "Arn"] });
    });

    it("invokes only the starter", () => {
      const [invoke] = allows("lambda");
      expect(invoke!.actions).toEqual(["lambda:InvokeFunction"]);
      expect(imported(invoke!.resource as never)).toEqual({ "Fn::GetAtt": [runnerId("AWS::Lambda::Function", "Starter"), "Arn"] });
    });
  });

  it("tells the team, run log and chat functions which pool and web client to trust", () => {
    for (const name of ["Team", "Runs", "Chat"]) {
      const { USER_POOL_ID, WEB_CLIENT_ID } = fn(name).Environment.Variables;
      expect(imported(USER_POOL_ID)).toEqual({ Ref: idOf("AWS::Cognito::UserPool") });
      expect(imported(WEB_CLIENT_ID)).toEqual({ Ref: webClientId() });
    }
  });

  it("lets only the team function change Cognito's app clients", () => {
    for (const name of ["Runs", "Chat"]) {
      expect(statementsFor(template, name).flatMap(({ actions }) => actions).filter((action) => action.startsWith("cognito-idp:"))).toEqual([]);
    }
  });

  it("lets the run log's function only read the database URL and the run records", () => {
    const statements = statementsFor(template, "Runs");
    expect(statements).toHaveLength(4);
    for (const statement of readsTheDatabaseUrl) expect(statements).toContainEqual(statement);
    const datasets = { "Fn::GetAtt": [runnerId("AWS::S3::Bucket", "Datasets"), "Arn"] };
    const list = statements.find(({ actions }) => actions.includes("s3:ListBucket"))!;
    expect(list).toMatchObject({ actions: ["s3:ListBucket"], condition: { StringLike: { "s3:prefix": "automation-run-events/*" } } });
    expect(imported(list.resource as never)).toEqual(datasets);
    const get = statements.find(({ actions }) => actions.includes("s3:GetObject"))!;
    expect(get.actions).toEqual(["s3:GetObject"]);
    const [, [bucket, suffix]] = (get.resource as { "Fn::Join": [string, [never, string]] })["Fn::Join"];
    expect(imported(bucket)).toEqual(datasets);
    expect(suffix).toBe("/automation-run-events/*");
  });

  it("lets the chat function only read the database URL and keep chat events", () => {
    const statements = statementsFor(template, "Chat");
    expect(statements).toHaveLength(4);
    for (const statement of readsTheDatabaseUrl) expect(statements).toContainEqual(statement);
    const datasets = { "Fn::GetAtt": [runnerId("AWS::S3::Bucket", "Datasets"), "Arn"] };
    const list = statements.find(({ actions }) => actions.includes("s3:ListBucket"))!;
    expect(list).toMatchObject({ actions: ["s3:ListBucket"], condition: { StringLike: { "s3:prefix": "chat-events/*" } } });
    expect(imported(list.resource as never)).toEqual(datasets);
    const objects = statements.find(({ actions }) => actions.includes("s3:GetObject"))!;
    expect(objects.actions.sort()).toEqual(["s3:GetObject", "s3:PutObject"]);
    const [, [bucket, suffix]] = (objects.resource as { "Fn::Join": [string, [never, string]] })["Fn::Join"];
    expect(imported(bucket)).toEqual(datasets);
    expect(suffix).toBe("/chat-events/*");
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

  it("runs on Node 24 arm64, with only ids and names in the environment", () => {
    const { USER_POOL_ID, WEB_CLIENT_ID, SCHEDULE_GROUP, STARTER_ARN, SCHEDULER_ROLE_ARN, ...rest } = fn("Team").Environment.Variables;
    expect(fn("Team")).toMatchObject({ Runtime: "nodejs24.x", Architectures: ["arm64"], MemorySize: 512, Timeout: 15 });
    expect(imported(USER_POOL_ID)).toEqual({ Ref: idOf("AWS::Cognito::UserPool") });
    expect(SCHEDULE_GROUP).toEqual(expect.any(String));
    expect([STARTER_ARN, SCHEDULER_ROLE_ARN].map(imported)).not.toContain(undefined);
    expect(rest).toEqual({ DATABASE_URL_PARAMETER: "/maple/runner/database-url", WEB_URLS: webUrls.join(",") });

    expect(imported(WEB_CLIENT_ID)).toEqual({ Ref: webClientId() });
    const { DATASETS_BUCKET, ...others } = withoutTokenCheck("Runs");
    expect(fn("Runs")).toMatchObject({ Runtime: "nodejs24.x", Architectures: ["arm64"], MemorySize: 1024, Timeout: 25 });
    expect(imported(DATASETS_BUCKET)).toEqual({ Ref: runnerId("AWS::S3::Bucket", "Datasets") });
    expect(others).toEqual({ DATABASE_URL_PARAMETER: "/maple/runner/database-url" });
  });

  it("runs the chat function like the run log's", () => {
    const { DATASETS_BUCKET, ...others } = withoutTokenCheck("Chat");
    expect(fn("Chat")).toMatchObject({ Runtime: "nodejs24.x", Architectures: ["arm64"], MemorySize: 1024, Timeout: 25 });
    expect(imported(DATASETS_BUCKET)).toEqual({ Ref: runnerId("AWS::S3::Bucket", "Datasets") });
    expect(others).toEqual({ DATABASE_URL_PARAMETER: "/maple/runner/database-url" });
  });

  it("keeps logs for one week", () => {
    const groups = Object.values(template.findResources("AWS::Logs::LogGroup"));
    expect(groups.map((group) => group.Properties.RetentionInDays)).toEqual([7, 7, 7]);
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
      const app = unbundledApp();
      const { userPool, webClient } = new IdentityStack(app, "Identity", { env, webUrls });
      const runner = new RunnerStack(app, "Runner", { env, timerEnabled: false });
      const domain = { name: "api.maple.example", certificateArn: arn };
      return Template.fromStack(new ApiStack(app, "Api", { env, webUrls, userPool, webClient, domain, runner }));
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
