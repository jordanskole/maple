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

/** The one role, or the one policy's statements, whose logical id starts with `prefix`. */
function roleNamed(prefix: string) {
  const roles = Object.entries(template.findResources("AWS::IAM::Role")).filter(([id]) => id.startsWith(prefix));
  if (roles.length !== 1) throw new Error(`${roles.length} roles start with ${prefix}`);
  return roles[0]![1];
}

function statementsOf(prefix: string): Statement[] {
  return Object.entries(template.findResources("AWS::IAM::Policy"))
    .filter(([id]) => id.startsWith(prefix))
    .flatMap(([, policy]) => policy.Properties.PolicyDocument.Statement as Statement[]);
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
    const [statement] = roleNamed("DeployRole").Properties.AssumeRolePolicyDocument.Statement;
    expect(statement.Action).toBe("sts:AssumeRoleWithWebIdentity");
    expect(statement.Condition.StringLike).toEqual({
      "token.actions.githubusercontent.com:sub": "repo:example@1234/maple@5678:ref:refs/tags/v*",
    });
    expect(statement.Condition.StringEquals).toEqual({
      "token.actions.githubusercontent.com:aud": "sts.amazonaws.com",
    });
  });

  it("may only assume the CDK bootstrap roles and read the migrate URL", () => {
    const statements = statementsOf("DeployRole");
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

  it("lets only this repo's pull request runs assume the review role", () => {
    const statements = roleNamed("ReviewRole").Properties.AssumeRolePolicyDocument.Statement;
    expect(statements).toHaveLength(1);
    expect(statements[0].Action).toBe("sts:AssumeRoleWithWebIdentity");
    expect(statements[0].Condition).toEqual({
      StringEquals: {
        "token.actions.githubusercontent.com:aud": "sts.amazonaws.com",
        "token.actions.githubusercontent.com:sub": "repo:example@1234/maple@5678:pull_request",
      },
    });
  });

  it("lets the review role call one model and nothing else", () => {
    const partition = { Ref: "AWS::Partition" };
    const profile = {
      "Fn::Join": ["", ["arn:", partition, ":bedrock:us-east-2:000000000000:inference-profile/us.moonshotai.kimi-k3.1"]],
    };
    expect(roleNamed("ReviewRole").Properties.ManagedPolicyArns).toBeUndefined();
    expect(statementsOf("ReviewRole")).toEqual([
      { Effect: "Allow", Action: "bedrock:InvokeModel", Resource: profile },
      {
        Effect: "Allow",
        Action: "bedrock:InvokeModel",
        Resource: ["us-east-1", "us-east-2", "us-west-2"].map((region) => ({
          "Fn::Join": ["", ["arn:", partition, `:bedrock:${region}::foundation-model/moonshotai.kimi-k3.1`]],
        })),
        Condition: { StringEquals: { "bedrock:InferenceProfileArn": profile } },
      },
    ]);
  });

  it("outputs the review role's ARN", () => {
    template.hasOutput("ReviewRoleArn", {});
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
