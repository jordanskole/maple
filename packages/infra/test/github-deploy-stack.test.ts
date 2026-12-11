import { App } from "aws-cdk-lib";
import { Template } from "aws-cdk-lib/assertions";
import { describe, expect, it } from "vitest";
import { addStacks } from "../lib/app.js";
import { GitHubDeployStack } from "../lib/github-deploy-stack.js";

const env = { account: "000000000000", region: "us-east-2" };
const template = Template.fromStack(
  new GitHubDeployStack(new App(), "TestGitHubDeploy", { env, githubSubject: "repo:example@1234/maple@5678" }),
);

type Statement = { Action: string | string[]; Resource: unknown; Condition?: Record<string, Record<string, unknown>> };

function deployRole() {
  const roles = Object.values(template.findResources("AWS::IAM::Role"));
  const role = roles.find((r) =>
    JSON.stringify(r.Properties.AssumeRolePolicyDocument).includes("token.actions.githubusercontent.com"),
  );
  if (!role) throw new Error("no deploy role");
  return role;
}

function deployStatements(): Statement[] {
  return Object.values(template.findResources("AWS::IAM::Policy")).flatMap(
    (p) => p.Properties.PolicyDocument.Statement as Statement[],
  );
}

describe("GitHubDeployStack", () => {
  it("creates the GitHub OIDC provider for sts.amazonaws.com", () => {
    const providers = {
      ...template.findResources("Custom::AWSCDKOpenIdConnectProvider"),
      ...template.findResources("AWS::IAM::OIDCProvider"),
    };
    const props = Object.values(providers).map((p) => p.Properties);
    expect(props).toHaveLength(1);
    expect(props[0].Url).toBe("https://token.actions.githubusercontent.com");
    expect(props[0].ClientIDList ?? props[0].ClientIdList).toEqual(["sts.amazonaws.com"]);
  });

  it("trusts only v tags of the repo, by GitHub's immutable subject", () => {
    const [statement] = deployRole().Properties.AssumeRolePolicyDocument.Statement;
    expect(statement.Action).toBe("sts:AssumeRoleWithWebIdentity");
    expect(statement.Condition.StringLike).toEqual({
      "token.actions.githubusercontent.com:sub": "repo:example@1234/maple@5678:ref:refs/tags/v*",
    });
    expect(statement.Condition.StringEquals).toEqual({
      "token.actions.githubusercontent.com:aud": "sts.amazonaws.com",
    });
  });

  it("may only assume the CDK bootstrap roles and read the migrate URL", () => {
    const statements = deployStatements();
    const actions = statements.flatMap((s) => [s.Action].flat()).sort();
    expect(actions).toEqual(["kms:Decrypt", "ssm:GetParameter", "sts:AssumeRole"]);

    const assume = statements.find((s) => s.Action === "sts:AssumeRole")!;
    expect(JSON.stringify(assume.Resource)).toContain(":role/cdk-hnb659fds-*");

    const read = statements.find((s) => s.Action === "ssm:GetParameter")!;
    expect(JSON.stringify(read.Resource)).toContain("parameter/maple/deploy/migrate-database-url");
    expect(JSON.stringify(statements)).not.toContain("runner/database-url");

    const decrypt = statements.find((s) => s.Action === "kms:Decrypt")!;
    expect(decrypt.Condition).toEqual({ StringEquals: { "kms:ViaService": "ssm.us-east-2.amazonaws.com" } });
  });

  it("outputs the role ARN", () => {
    template.hasOutput("DeployRoleArn", {});
  });

  it("accepts the classic subject of a repo without immutable subjects", () => {
    const classic = Template.fromStack(
      new GitHubDeployStack(new App(), "Classic", { env, githubSubject: "repo:example/maple" }),
    );
    expect(JSON.stringify(classic.toJSON())).toContain('"repo:example/maple:ref:refs/tags/v*"');
  });

  it.each(["example/maple", "repo:", "repo:example/maple:ref:refs/heads/main", "repo:*"])(
    "refuses %j as a subject prefix",
    (githubSubject) => {
      expect(() => new GitHubDeployStack(new App(), "Bad", { env, githubSubject })).toThrow(/sub_claim_prefix/);
    },
  );
});

describe("addStacks", () => {
  // Skip bundling the runner's functions: only the stack list matters here.
  const context = { "aws:cdk:bundling-stacks": [] };

  it("adds no MapleGitHubDeploy without githubSubject context", () => {
    const app = new App({ context });
    addStacks(app);
    expect(app.node.tryFindChild("MapleGitHubDeploy")).toBeUndefined();
    expect(app.node.tryFindChild("MapleRunner")).toBeDefined();
    expect(app.node.tryFindChild("MapleIdentity")).toBeDefined();
  });

  it("adds MapleGitHubDeploy with githubSubject context", () => {
    const app = new App({ context: { ...context, githubSubject: "repo:example@1234/maple@5678" } });
    addStacks(app);
    expect(app.node.tryFindChild("MapleGitHubDeploy")).toBeInstanceOf(GitHubDeployStack);
  });
});
