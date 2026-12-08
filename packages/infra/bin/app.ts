import { App } from "aws-cdk-lib";
import { RunnerStack } from "../lib/runner-stack.js";

const app = new App();

// Account comes from the active AWS profile; the Region is the project's selected Region.
new RunnerStack(app, "MapleRunner", {
  env: { account: process.env.CDK_DEFAULT_ACCOUNT, region: "us-east-2" },
  timerEnabled: app.node.tryGetContext("timer") === "on",
  build: app.node.tryGetContext("build"),
  testEntries: app.node.tryGetContext("testEntries") === "on",
});
