import { CfnOutput, Duration, Stack, type StackProps } from "aws-cdk-lib";
import * as iam from "aws-cdk-lib/aws-iam";
import type { Construct } from "constructs";
import { MIGRATE_DATABASE_URL_PARAMETER, readParameterStatements } from "./node-function.js";

export type GitHubDeployStackProps = StackProps & {
  /** The GitHub repository allowed to deploy, as `owner/name`. */
  githubRepo: string;
};

const GITHUB_OIDC_HOST = "token.actions.githubusercontent.com";

/**
 * Lets GitHub Actions deploy the other stacks from a `v*` tag of one repository,
 * with no stored AWS keys. Deployed by hand once (`-c githubRepo=owner/name`),
 * never by the deploy workflow, so CI can never widen its own trust.
 *
 * The role can only assume the CDK bootstrap roles (which do the actual deploy)
 * and read the direct database URL that migrations need.
 */
export class GitHubDeployStack extends Stack {
  constructor(scope: Construct, id: string, props: GitHubDeployStackProps) {
    if (!/^[\w.-]+\/[\w.-]+$/.test(props.githubRepo)) {
      throw new Error(`githubRepo must be owner/name, got "${props.githubRepo}"`);
    }
    super(scope, id, props);

    const provider = new iam.OpenIdConnectProvider(this, "GitHubOidc", {
      url: `https://${GITHUB_OIDC_HOST}`,
      clientIds: ["sts.amazonaws.com"],
    });

    const role = new iam.Role(this, "DeployRole", {
      description: `Deploys from v* tags of ${props.githubRepo} (GitHub Actions)`,
      maxSessionDuration: Duration.hours(1),
      assumedBy: new iam.WebIdentityPrincipal(provider.openIdConnectProviderArn, {
        StringEquals: { [`${GITHUB_OIDC_HOST}:aud`]: "sts.amazonaws.com" },
        StringLike: { [`${GITHUB_OIDC_HOST}:sub`]: `repo:${props.githubRepo}:ref:refs/tags/v*` },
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
