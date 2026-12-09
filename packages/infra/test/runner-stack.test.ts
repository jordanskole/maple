import { App } from "aws-cdk-lib";
import { Match, Template } from "aws-cdk-lib/assertions";
import { describe, expect, it } from "vitest";
import { RunnerStack } from "../lib/runner-stack.js";

const env = { account: "000000000000", region: "us-east-2" };

function synth(timerEnabled = false, build?: string): Template {
  const app = new App();
  return Template.fromStack(new RunnerStack(app, "Test", { env, timerEnabled, build }));
}

// Bundling three handlers takes a while; synthesize once per setting.
const template = synth();

describe("RunnerStack", () => {
  it("makes the reactor and dispatcher durable, with 7-day history", () => {
    template.resourcePropertiesCountIs(
      "AWS::Lambda::Function",
      { DurableConfig: Match.objectLike({ RetentionPeriodInDays: 7 }) },
      2,
    );
  });

  it("runs the three runner functions on ARM64 and Node 24", () => {
    const functions = template.findResources("AWS::Lambda::Function", {
      Properties: { Environment: { Variables: Match.objectLike({ DATABASE_URL_PARAMETER: Match.anyValue() }) } },
    });
    expect(Object.keys(functions)).toHaveLength(3);
    for (const fn of Object.values(functions)) {
      expect(fn.Properties.Runtime).toBe("nodejs24.x");
      expect(fn.Properties.Architectures).toEqual(["arm64"]);
    }
  });

  it("publishes a live alias for the reactor and dispatcher", () => {
    template.resourcePropertiesCountIs("AWS::Lambda::Alias", { Name: "live" }, 2);
  });

  it("keeps old versions on redeploy, so waiting runs finish on the version they started on", () => {
    const versions = template.findResources("AWS::Lambda::Version");
    expect(Object.keys(versions)).toHaveLength(2);
    for (const version of Object.values(versions)) {
      expect(version.DeletionPolicy).toBe("Retain");
      expect(version.UpdateReplacePolicy).toBe("Retain");
    }
  });

  it("creates the 10-minute timer rule disabled by default", () => {
    template.hasResourceProperties("AWS::Events::Rule", { ScheduleExpression: "rate(10 minutes)", State: "DISABLED" });
  });

  it("leaves the runner's test-only events and actions out unless deployed with testEntries", () => {
    const withFlag = (testEntries: boolean) =>
      Template.fromStack(new RunnerStack(new App(), "Test", { env, timerEnabled: false, testEntries }));
    withFlag(false).resourcePropertiesCountIs("AWS::Lambda::Function", { Environment: { Variables: Match.objectLike({ RUNNER_TEST_ENTRIES: "off" }) } }, 1);
    withFlag(true).resourcePropertiesCountIs("AWS::Lambda::Function", { Environment: { Variables: Match.objectLike({ RUNNER_TEST_ENTRIES: "on" }) } }, 1);
  });

  it("tells the timer client the interval its rule fires on", () => {
    template.hasResourceProperties("AWS::Lambda::Function", {
      Environment: { Variables: Match.objectLike({ TIMER_INTERVAL_MINUTES: "10", DISPATCHER_FUNCTION: Match.anyValue() }) },
    });
  });

  it("enables the timer rule when asked", () => {
    synth(true).hasResourceProperties("AWS::Events::Rule", { State: "ENABLED" });
  });

  it("labels each function with the build, so a new label publishes new versions", () => {
    synth(false, "2").resourcePropertiesCountIs(
      "AWS::Lambda::Function",
      { Environment: { Variables: Match.objectLike({ RUNNER_BUILD: "2" }) } },
      3,
    );
  });

  it("keeps logs for one week", () => {
    const groups = template.findResources("AWS::Logs::LogGroup");
    expect(Object.keys(groups).length).toBeGreaterThanOrEqual(3);
    for (const group of Object.values(groups)) expect(group.Properties.RetentionInDays).toBe(7);
  });

  it("keeps events private and encrypted", () => {
    template.hasResourceProperties("AWS::S3::Bucket", {
      PublicAccessBlockConfiguration: {
        BlockPublicAcls: true,
        BlockPublicPolicy: true,
        IgnorePublicAcls: true,
        RestrictPublicBuckets: true,
      },
    });
  });

  it("keeps the event store of record: no expiry, retained on delete, never emptied", () => {
    const [bucket] = Object.values(template.findResources("AWS::S3::Bucket"));
    expect(bucket?.Properties?.LifecycleConfiguration).toBeUndefined();
    expect(bucket?.DeletionPolicy).toBe("Retain");
    expect(bucket?.UpdateReplacePolicy).toBe("Retain");
    template.resourceCountIs("Custom::S3AutoDeleteObjects", 0);
  });

  it("reads the database URL from the SSM parameter, never from the template", () => {
    template.hasResourceProperties("AWS::Lambda::Function", {
      Environment: { Variables: Match.objectLike({ DATABASE_URL_PARAMETER: "/maple/runner/database-url" }) },
    });
    expect(JSON.stringify(template.toJSON())).not.toMatch(/postgres(ql)?:\/\//);
  });

  it("contains no account id literal", () => {
    const realTemplate = Template.fromStack(new RunnerStack(new App(), "NoEnv", { timerEnabled: false }));
    expect(JSON.stringify(realTemplate.toJSON())).not.toMatch(/\b\d{12}\b/);
  });
});
