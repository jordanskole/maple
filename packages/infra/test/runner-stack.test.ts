import { runEventKey } from "@maple/datasets";
import { createRunEvent, RUN_FINISHED } from "@maple/schema";
import { Match, Template } from "aws-cdk-lib/assertions";
import { describe, expect, it } from "vitest";
import { CHAT_EVENTS_PREFIX, RUN_RECORDS_PREFIX } from "../lib/node-function.js";
import { RunnerStack } from "../lib/runner-stack.js";
import { statementsFor, unbundledApp } from "./helpers.js";

const env = { account: "000000000000", region: "us-east-2" };

function synth(timerEnabled = false, build?: string): Template {
  return Template.fromStack(new RunnerStack(unbundledApp(), "Test", { env, timerEnabled, build }));
}

const template = synth();

describe("RunnerStack", () => {
  it("makes the reactor and dispatcher durable, with 7-day history", () => {
    template.resourcePropertiesCountIs(
      "AWS::Lambda::Function",
      { DurableConfig: Match.objectLike({ RetentionPeriodInDays: 7 }) },
      2,
    );
  });

  it("runs the four runner functions on ARM64 and Node 24", () => {
    const functions = template.findResources("AWS::Lambda::Function", {
      Properties: { Environment: { Variables: Match.objectLike({ DATABASE_URL_PARAMETER: Match.anyValue() }) } },
    });
    expect(Object.keys(functions)).toHaveLength(4);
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
      Template.fromStack(new RunnerStack(unbundledApp(), "Test", { env, timerEnabled: false, testEntries }));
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
      4,
    );
  });

  it("keeps logs for one week", () => {
    const groups = template.findResources("AWS::Logs::LogGroup");
    expect(Object.keys(groups).length).toBeGreaterThanOrEqual(3);
    for (const group of Object.values(groups)) expect(group.Properties.RetentionInDays).toBe(7);
  });

  const buckets = Object.values(template.findResources("AWS::S3::Bucket"));

  it("keeps events and datasets private, encrypted and SSL-only", () => {
    expect(buckets).toHaveLength(2);
    for (const bucket of buckets) {
      expect(bucket.Properties.PublicAccessBlockConfiguration).toEqual({
        BlockPublicAcls: true,
        BlockPublicPolicy: true,
        IgnorePublicAcls: true,
        RestrictPublicBuckets: true,
      });
      expect(bucket.Properties.BucketEncryption).toBeDefined();
    }
    template.resourcePropertiesCountIs(
      "AWS::S3::BucketPolicy",
      { PolicyDocument: { Statement: Match.arrayWith([Match.objectLike({ Effect: "Deny", Condition: { Bool: { "aws:SecureTransport": "false" } } })]) } },
      2,
    );
  });

  it("keeps the stores of record: no expiry, retained on delete, never emptied", () => {
    for (const bucket of buckets) {
      expect(bucket.Properties.LifecycleConfiguration).toBeUndefined();
      expect(bucket.DeletionPolicy).toBe("Retain");
      expect(bucket.UpdateReplacePolicy).toBe("Retain");
    }
    template.resourceCountIs("Custom::S3AutoDeleteObjects", 0);
  });

  it("lets the reactor add run records and chat messages, and nothing else in S3", () => {
    const datasets = Object.keys(template.findResources("AWS::S3::Bucket")).find((id) => id.startsWith("Datasets"))!;
    const under = (prefix: string) => ({ "Fn::Join": ["", [{ "Fn::GetAtt": [datasets, "Arn"] }, `/${prefix}*`]] });
    // A message with no parent is only written: no read, no list, so no Get or ListBucket.
    expect(statementsFor(template, "Reactor").filter((s) => s.actions.some((a) => a.startsWith("s3:")))).toEqual([
      { actions: ["s3:PutObject"], resource: under(RUN_RECORDS_PREFIX) },
      { actions: ["s3:PutObject"], resource: under(CHAT_EVENTS_PREFIX) },
    ]);
    template.hasResourceProperties("AWS::Lambda::Function", {
      Environment: { Variables: Match.objectLike({ DATASETS_BUCKET: { Ref: datasets }, RUNNER_TEST_ENTRIES: "off" }) },
    });
  });

  it("has an ordinary starter function that gives up on a call after an hour", () => {
    const starters = template.findResources("AWS::Lambda::Function", {
      Properties: { Environment: { Variables: Match.objectLike({ REACTOR_FUNCTION: Match.anyValue() }) }, DurableConfig: Match.absent() },
    });
    const [id] = Object.keys(starters);
    expect(Object.keys(starters)).toHaveLength(1);
    template.hasResourceProperties("AWS::Lambda::EventInvokeConfig", { FunctionName: { Ref: id }, MaximumEventAgeInSeconds: 3600 });
  });

  it("gives schedules one group, and a role that only this group may use and that can only call the starter", () => {
    template.resourceCountIs("AWS::Scheduler::ScheduleGroup", 1);
    const [group] = Object.keys(template.findResources("AWS::Scheduler::ScheduleGroup"));
    template.hasResourceProperties("AWS::IAM::Role", {
      AssumeRolePolicyDocument: {
        Statement: [
          {
            Action: "sts:AssumeRole",
            Effect: "Allow",
            Principal: { Service: "scheduler.amazonaws.com" },
            Condition: { StringEquals: { "aws:SourceArn": { "Fn::GetAtt": [group, "Arn"] } } },
          },
        ],
      },
    });
    const starter = Object.keys(template.findResources("AWS::Lambda::Function")).find((id) => id.startsWith("Starter"))!;
    expect(statementsFor(template, "SchedulerRole")).toEqual([
      { actions: ["lambda:InvokeFunction"], resource: { "Fn::GetAtt": [starter, "Arn"] } },
    ]);
  });

  it("reads the database URL from the SSM parameter, never from the template", () => {
    template.hasResourceProperties("AWS::Lambda::Function", {
      Environment: { Variables: Match.objectLike({ DATABASE_URL_PARAMETER: "/maple/runner/database-url" }) },
    });
    expect(JSON.stringify(template.toJSON())).not.toMatch(/postgres(ql)?:\/\//);
  });

  it("contains no account id literal", () => {
    const realTemplate = Template.fromStack(new RunnerStack(unbundledApp(), "NoEnv", { timerEnabled: false }));
    expect(JSON.stringify(realTemplate.toJSON())).not.toMatch(/\b\d{12}\b/);
  });
});

it("lets the reactor write where the run log's files go", () => {
  const ids = { householdId: "0190a000-0000-7000-8000-000000000001", automationId: "0190a000-0000-7000-8000-000000000002", runId: "r" };
  const time = "2026-12-12T14:00:00.000Z";
  const key = runEventKey(createRunEvent(ids, 0, time, RUN_FINISHED, { status: "done", error: null }), time);
  expect(key.startsWith(RUN_RECORDS_PREFIX)).toBe(true);
});
