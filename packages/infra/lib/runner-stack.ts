import path from "node:path";
import { Annotations, CfnOutput, Duration, RemovalPolicy, Stack, type StackProps } from "aws-cdk-lib";
import * as events from "aws-cdk-lib/aws-events";
import * as targets from "aws-cdk-lib/aws-events-targets";
import * as iam from "aws-cdk-lib/aws-iam";
import * as lambda from "aws-cdk-lib/aws-lambda";
import { NodejsFunction, type NodejsFunctionProps } from "aws-cdk-lib/aws-lambda-nodejs";
import * as logs from "aws-cdk-lib/aws-logs";
import * as s3 from "aws-cdk-lib/aws-s3";
import * as scheduler from "aws-cdk-lib/aws-scheduler";
import type { Construct } from "constructs";
import {
  CHAT_EVENTS_PREFIX,
  DATABASE_URL_PARAMETER,
  duckDbBundling,
  GOOGLE_CLIENT_PARAMETER,
  memberSecretsStatements,
  nodeFunctionDefaults,
  readDatabaseUrlStatements,
  readParameterStatements,
  RUN_RECORDS_PREFIX,
} from "./node-function.js";

export { DATABASE_URL_PARAMETER };
export const LIVE_ALIAS = "live";

const handlers = path.resolve(import.meta.dirname, "../../../apps/durable-functions/src/adapters/aws-durable/handlers");

/**
 * `build` labels the functions; changing it publishes new versions without a code change.
 * `testEntries` lets the reactor run the test event and stub actions (deploy tests only).
 */
export type RunnerStackProps = StackProps & { timerEnabled: boolean; build?: string; testEntries?: boolean };

/**
 * The automation runner, on Lambda durable functions: timer client → dispatcher → reactor for events in the bucket, and
 * EventBridge Scheduler → starter → reactor for schedules. The API creates the schedules.
 */
export class RunnerStack extends Stack {
  /** What happened, as Parquet files: the run log. */
  readonly datasets: s3.Bucket;
  /** Starts one run of one automation. */
  readonly starter: lambda.IFunction;
  /** Holds one schedule per automation that is on. */
  readonly scheduleGroup: scheduler.ScheduleGroup;
  /** What Scheduler runs as: it can call the starter and nothing else. */
  readonly schedulerRole: iam.Role;

  constructor(scope: Construct, id: string, props: RunnerStackProps) {
    super(scope, id, props);

    // The event store of record: events live nowhere else, so they never expire and
    // the bucket outlives the stack (a destroy, or a change to its logical id).
    const storeOfRecord: s3.BucketProps = {
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      encryption: s3.BucketEncryption.S3_MANAGED,
      enforceSSL: true,
      removalPolicy: RemovalPolicy.RETAIN,
    };
    const bucket = new s3.Bucket(this, "Events", storeOfRecord);
    this.datasets = new s3.Bucket(this, "Datasets", storeOfRecord);

    const readDatabaseUrl = readDatabaseUrlStatements(this);

    const fn = (name: string, entry: string, durable: boolean, environment: Record<string, string>, overrides: Partial<NodejsFunctionProps> = {}) => {
      const logGroup = new logs.LogGroup(this, `${name}Logs`, {
        retention: logs.RetentionDays.ONE_WEEK,
        removalPolicy: RemovalPolicy.DESTROY,
      });
      const f = new NodejsFunction(this, name, {
        entry: path.join(handlers, entry),
        ...nodeFunctionDefaults,
        memorySize: 512,
        timeout: Duration.minutes(1),
        logGroup,
        // Durable runs are bound to the version they started on: never delete an old
        // version on redeploy. CloudFormation stops tracking it; it stays until removed by hand.
        ...(durable ? { currentVersionOptions: { removalPolicy: RemovalPolicy.RETAIN } } : {}),
        environment: { DATABASE_URL_PARAMETER, RUNNER_BUILD: props.build ?? "1", ...environment },
        ...(durable
          ? { durableConfig: { executionTimeout: Duration.days(365), retentionPeriod: Duration.days(7) } }
          : {}),
        ...overrides,
      });
      readDatabaseUrl.forEach((statement) => f.addToRolePolicy(statement));
      // Durable from their first deploy, so the "adding durability replaces the function" note does not apply.
      if (durable) Annotations.of(f).acknowledgeInfo("aws-lambda:Function.DurableConfig");
      return f;
    };

    const listExecutions = (target: lambda.IFunction) =>
      new iam.PolicyStatement({
        actions: ["lambda:ListDurableExecutionsByFunction"],
        resources: [target.functionArn, `${target.functionArn}:*`],
      });

    const reactor = fn(
      "Reactor",
      "reactor.ts",
      true,
      { RUNNER_TEST_ENTRIES: props.testEntries ? "on" : "off", DATASETS_BUCKET: this.datasets.bucketName },
      { bundling: duckDbBundling },
    );
    // Gmail actions read a member's token and the Google client at run time; they never write either.
    memberSecretsStatements(this, ["ssm:GetParameter"]).forEach((statement) => reactor.addToRolePolicy(statement));
    readParameterStatements(this, GOOGLE_CLIENT_PARAMETER).forEach((statement) => reactor.addToRolePolicy(statement));
    reactor.addToRolePolicy(
      new iam.PolicyStatement({ actions: ["s3:PutObject"], resources: [this.datasets.arnForObjects(`${RUN_RECORDS_PREFIX}*`)] }),
    );
    // A chat post from an automation is a new file and never a reply, so it needs no Get or ListBucket.
    reactor.addToRolePolicy(
      new iam.PolicyStatement({ actions: ["s3:PutObject"], resources: [this.datasets.arnForObjects(`${CHAT_EVENTS_PREFIX}*`)] }),
    );
    const reactorLive = new lambda.Alias(this, "ReactorLive", { aliasName: LIVE_ALIAS, version: reactor.currentVersion });

    const dispatcher = fn("Dispatcher", "dispatcher.ts", true, { REACTOR_FUNCTION: reactor.functionName });
    const dispatcherLive = new lambda.Alias(this, "DispatcherLive", {
      aliasName: LIVE_ALIAS,
      version: dispatcher.currentVersion,
    });
    reactorLive.grantInvoke(dispatcher);
    dispatcher.addToRolePolicy(listExecutions(reactor));

    // The timer client reads its interval from here, so the rule and the lookback math cannot drift apart.
    const timerIntervalMinutes = 10;
    const timer = fn("TimerClient", "timer-client.ts", false, {
      TIMER_INTERVAL_MINUTES: String(timerIntervalMinutes),
      DISPATCHER_FUNCTION: dispatcher.functionName,
      EVENTS_BUCKET: bucket.bucketName,
    });
    bucket.grantRead(timer);
    dispatcherLive.grantInvoke(timer);
    timer.addToRolePolicy(listExecutions(dispatcher));

    new events.Rule(this, "Timer", {
      schedule: events.Schedule.rate(Duration.minutes(timerIntervalMinutes)),
      enabled: props.timerEnabled,
      targets: [new targets.LambdaFunction(timer)],
    });

    const starter = fn("Starter", "starter.ts", false, { REACTOR_FUNCTION: reactor.functionName }, { maxEventAge: Duration.hours(1) });
    reactorLive.grantInvoke(starter);
    starter.addToRolePolicy(listExecutions(reactor));
    this.starter = starter;

    this.scheduleGroup = new scheduler.ScheduleGroup(this, "Schedules");
    this.schedulerRole = new iam.Role(this, "SchedulerRole", {
      // Scheduler names the group, not the schedule, as the source.
      assumedBy: new iam.ServicePrincipal("scheduler.amazonaws.com", {
        conditions: { StringEquals: { "aws:SourceArn": this.scheduleGroup.scheduleGroupArn } },
      }),
    });
    this.schedulerRole.addToPolicy(new iam.PolicyStatement({ actions: ["lambda:InvokeFunction"], resources: [starter.functionArn] }));

    new CfnOutput(this, "DatasetsBucketName", { value: this.datasets.bucketName });
    new CfnOutput(this, "ScheduleGroupName", { value: this.scheduleGroup.scheduleGroupName });
    new CfnOutput(this, "EventsBucketName", { value: bucket.bucketName });
    new CfnOutput(this, "ReactorFunctionName", { value: reactor.functionName });
    new CfnOutput(this, "DispatcherFunctionName", { value: dispatcher.functionName });
  }
}
