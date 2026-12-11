import { CfnOutput, Duration, Stack, type StackProps } from "aws-cdk-lib";
import * as iam from "aws-cdk-lib/aws-iam";
import type { Construct } from "constructs";
import { MIGRATE_DATABASE_URL_PARAMETER, readParameterStatements } from "./node-function.js";

export type GitHubDeployStackProps = StackProps & {
  /**
   * The start of the OIDC `sub` claim for the repository allowed to deploy, exactly as GitHub reports it:
   * `gh api repos/<owner>/<repo>/actions/oidc/customization/sub --jq .sub_claim_prefix`.
   * With immutable subjects (GitHub's default for newer repos) it carries ids, e.g.
   * `repo:owner@123/name@456`, so a renamed or re-created repo cannot match; otherwise `repo:owner/name`.
   */
  githubSubject: string;
};

const GITHUB_OIDC_HOST = "token.actions.githubusercontent.com";

/**
 * Lets GitHub Actions deploy the other stacks from a `v*` tag of one repository,
 * with no stored AWS keys. Deployed by hand once (`-c githubSubject=<sub_claim_prefix>`),
 * never by the deploy workflow, so CI can never widen its own trust.
 *
 * The role can only assume the CDK bootstrap roles (which do the actual deploy)
 * and read the direct database URL that migrations need.
 */
export class GitHubDeployStack extends Stack {
  constructor(scope: Construct, id: string, props: GitHubDeployStackProps) {
    if (!/^repo:[\w.-]+(@\d+)?\/[\w.-]+(@\d+)?$/.test(props.githubSubject)) {
      throw new Error(
        `githubSubject must be the repo's OIDC sub_claim_prefix (repo:owner/name or repo:owner@id/name@id), got "${props.githubSubject}"`,
      );
    }
    super(scope, id, props);

    const provider = new iam.OpenIdConnectProvider(this, "GitHubOidc", {
      url: `https://${GITHUB_OIDC_HOST}`,
      clientIds: ["sts.amazonaws.com"],
    });

    const role = new iam.Role(this, "DeployRole", {
      description: `Deploys from v* tags of ${props.githubSubject} (GitHub Actions)`,
      maxSessionDuration: Duration.hours(1),
      assumedBy: new iam.WebIdentityPrincipal(provider.openIdConnectProviderArn, {
        StringEquals: { [`${GITHUB_OIDC_HOST}:aud`]: "sts.amazonaws.com" },
        StringLike: { [`${GITHUB_OIDC_HOST}:sub`]: `${props.githubSubject}:ref:refs/tags/v*` },
      }),
    });

    role.addToPolicy(
      new iam.PolicyStatement({
        actions: ["sts:AssumeRole"],
        resources: [`arn:${this.partition}:iam::${this.account}:role/cdk-hnb659fds-*-${this.account}-${this.region}`],
      }),
    );
    for (const statement of readParameterStatements(this, MIGRATE_DATABASE_URL_PARAMETER)) {
      role.addToPolicy(statement);
    }

    new CfnOutput(this, "DeployRoleArn", {
      value: role.roleArn,
      description: "Set as the repository variable AWS_DEPLOY_ROLE_ARN",
    });
  }
}
