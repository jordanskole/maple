import path from "node:path";
import type { App } from "aws-cdk-lib";
import { ApiStack } from "./api-stack.js";
import { GitHubDeployStack } from "./github-deploy-stack.js";
import { IdentityStack } from "./identity-stack.js";
import { repoRoot } from "./node-function.js";
import { RunnerStack } from "./runner-stack.js";
import { WebStack } from "./web-stack.js";

/** Every stack of the app, configured from CDK context. */
export function addStacks(app: App): void {
  // Account comes from the active AWS profile; the Region is the project's selected Region.
  const env = { account: process.env.CDK_DEFAULT_ACCOUNT, region: "us-east-2" };

  const runner = new RunnerStack(app, "MapleRunner", {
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
  // The hosted web app's own address (`-c webDomain=a.example`) is always one of them.
  const webDomain = String(app.node.tryGetContext("webDomain") ?? "").trim();
  const webUrls = [...new Set(["http://localhost:3000/", ...(webDomain ? [`https://${webDomain}/`] : []), ...extraWebUrls])];
  const { userPool, webClient } = new IdentityStack(app, "MapleIdentity", { env, webUrls });
  // The API's own address (`-c apiDomain=api.a.example -c apiCertificateArn=<arn>`): both or neither.
  const apiDomain = String(app.node.tryGetContext("apiDomain") ?? "").trim();
  const apiCertificateArn = String(app.node.tryGetContext("apiCertificateArn") ?? "").trim();
  if (Boolean(apiDomain) !== Boolean(apiCertificateArn)) throw new Error("apiDomain and apiCertificateArn go together: set both or neither");
  const domain = apiDomain ? { name: apiDomain, certificateArn: apiCertificateArn } : undefined;
  new ApiStack(app, "MapleApi", { env, webUrls, userPool, webClient, domain, runner });

  // Only with `-c web=on`: it needs the built site, and that build needs the outputs of the two stacks above.
  if (app.node.tryGetContext("web") === "on") {
    const certificateArn = String(app.node.tryGetContext("webCertificateArn") ?? "").trim();
    if (!webDomain || !certificateArn) throw new Error("web=on needs -c webDomain=<domain> and -c webCertificateArn=<arn>");
    const dist = path.join(repoRoot, "apps/web/dist");
    new WebStack(app, "MapleWeb", { env, domain: webDomain, certificateArn, siteDir: path.join(dist, "client"), wasmDir: path.join(dist, "client-br") });
  }

  // Only for a clone that deploys from GitHub Actions (`-c githubSubject=<the repo's OIDC sub_claim_prefix>`).
  // Deployed by hand, never by CD.
  const githubSubject = String(app.node.tryGetContext("githubSubject") ?? "").trim();
  if (githubSubject) new GitHubDeployStack(app, "MapleGitHubDeploy", { env, githubSubject });
}
