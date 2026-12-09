import { App } from "aws-cdk-lib";
import { IdentityStack } from "../lib/identity-stack.js";
import { RunnerStack } from "../lib/runner-stack.js";

const app = new App();

// Account comes from the active AWS profile; the Region is the project's selected Region.
const env = { account: process.env.CDK_DEFAULT_ACCOUNT, region: "us-east-2" };

new RunnerStack(app, "MapleRunner", {
  env,
  timerEnabled: app.node.tryGetContext("timer") === "on",
  build: app.node.tryGetContext("build"),
  testEntries: app.node.tryGetContext("testEntries") === "on",
});

// Sign-in callback and sign-out URLs: local dev, plus any deployed origins (`-c webUrls=https://a/,https://b/`).
const extraWebUrls = String(app.node.tryGetContext("webUrls") ?? "")
  .split(",")
  .map((url) => url.trim())
  .filter(Boolean);
new IdentityStack(app, "MapleIdentity", { env, webUrls: ["http://localhost:3000/", ...extraWebUrls] });
