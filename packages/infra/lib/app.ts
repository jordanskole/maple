import type { App } from "aws-cdk-lib";
import { ApiStack } from "./api-stack.js";
import { GitHubDeployStack } from "./github-deploy-stack.js";
import { IdentityStack } from "./identity-stack.js";
import { RunnerStack } from "./runner-stack.js";

/** Every stack of the app, configured from CDK context. */
export function addStacks(app: App): void {
  // Account comes from the active AWS profile; the Region is the project's selected Region.
  const env = { account: process.env.CDK_DEFAULT_ACCOUNT, region: "us-east-2" };

  new RunnerStack(app, "MapleRunner", {
    env,
    timerEnabled: app.node.tryGetContext("timer") === "on",
    build: app.node.tryGetContext("build"),
    testEntries: app.node.tryGetContext("testEntries") === "on",
  });

  // The web app's URLs, for sign-in, sign-out and the API's CORS: local dev, plus any deployed origins (`-c webUrls=https://a/,https://b/`).
  const extraWebUrls = String(app.node.tryGetContext("webUrls") ?? "")
    .split(",")
    .map((url) => url.trim())
    .filter(Boolean);
  const webUrls = ["http://localhost:3000/", ...extraWebUrls];
  const { userPool, webClient } = new IdentityStack(app, "MapleIdentity", { env, webUrls });
  new ApiStack(app, "MapleApi", { env, webUrls, userPool, webClient });

  // Only for a clone that deploys from GitHub Actions (`-c githubSubject=<the repo's OIDC sub_claim_prefix>`).
  // Deployed by hand, never by CD.
  const githubSubject = String(app.node.tryGetContext("githubSubject") ?? "").trim();
  if (githubSubject) new GitHubDeployStack(app, "MapleGitHubDeploy", { env, githubSubject });
}
