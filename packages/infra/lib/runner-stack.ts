import path from "node:path";
import { Annotations, CfnOutput, Duration, RemovalPolicy, Stack, type StackProps } from "aws-cdk-lib";
import * as events from "aws-cdk-lib/aws-events";
import * as targets from "aws-cdk-lib/aws-events-targets";
import * as iam from "aws-cdk-lib/aws-iam";
import * as lambda from "aws-cdk-lib/aws-lambda";
import { NodejsFunction, OutputFormat } from "aws-cdk-lib/aws-lambda-nodejs";
import * as logs from "aws-cdk-lib/aws-logs";
import * as s3 from "aws-cdk-lib/aws-s3";
import type { Construct } from "constructs";

/** The SecureString parameter holding the Neon pooled connection string. Written by `deploy:secrets`, never by CDK. */
export const DATABASE_URL_PARAMETER = "/maple/runner/database-url";
export const LIVE_ALIAS = "live";

const handlers = path.resolve(import.meta.dirname, "../../../apps/durable-functions/src/adapters/aws-durable/handlers");
const repoRoot = path.resolve(import.meta.dirname, "../../..");

/**
 * `build` labels the functions; changing it publishes new versions without a code change.
 * `testEntries` lets the reactor run the test event and stub actions (deploy tests only).
 */
export type RunnerStackProps = StackProps & { timerEnabled: boolean; build?: string; testEntries?: boolean };

/** The automation runner: timer client → dispatcher → reactor, on Lambda durable functions. */
export class RunnerStack extends Stack {
  constructor(scope: Construct, id: string, props: RunnerStackProps) {
    super(scope, id, props);

    // The event store of record: events live nowhere else, so they never expire and
    // the bucket outlives the stack (a destroy, or a change to its logical id).
    const bucket = new s3.Bucket(this, "Events", {
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      encryption: s3.BucketEncryption.S3_MANAGED,
      enforceSSL: true,
      removalPolicy: RemovalPolicy.RETAIN,
    });

    const parameterArn = this.formatArn({
      service: "ssm",
      resource: "parameter",
      resourceName: DATABASE_URL_PARAMETER.slice(1),
    });
    const readDatabaseUrl = [
      new iam.PolicyStatement({ actions: ["ssm:GetParameter"], resources: [parameterArn] }),
      new iam.PolicyStatement({
        actions: ["kms:Decrypt"],
        resources: ["*"],
        conditions: { StringEquals: { "kms:ViaService": `ssm.${this.region}.amazonaws.com` } },
      }),
    ];

    const fn = (name: string, entry: string, durable: boolean, environment: Record<string, string>) => {
      const logGroup = new logs.LogGroup(this, `${name}Logs`, {
        retention: logs.RetentionDays.ONE_WEEK,
        removalPolicy: RemovalPolicy.DESTROY,
      });
      const f = new NodejsFunction(this, name, {
        entry: path.join(handlers, entry),
        projectRoot: repoRoot,
        depsLockFilePath: path.join(repoRoot, "package-lock.json"),
        runtime: lambda.Runtime.NODEJS_24_X,
        architecture: lambda.Architecture.ARM_64,
        memorySize: 512,
        timeout: Duration.minutes(1),
        logGroup,
        // Durable runs are bound to the version they started on: never delete an old
        // version on redeploy. CloudFormation stops tracking it; it stays until removed by hand.
        ...(durable ? { currentVersionOptions: { removalPolicy: RemovalPolicy.RETAIN } } : {}),
        environment: { DATABASE_URL_PARAMETER, RUNNER_BUILD: props.build ?? "1", ...environment },
        bundling: {
          format: OutputFormat.ESM,
          target: "node24",
          mainFields: ["module", "main"],
          banner: "import { createRequire as __mapleCreateRequire } from 'node:module'; const require = __mapleCreateRequire(import.meta.url);",
          externalModules: [],
        },
        ...(durable
          ? { durableConfig: { executionTimeout: Duration.days(365), retentionPeriod: Duration.days(7) } }
          : {}),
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

    const reactor = fn("Reactor", "reactor.ts", true, { RUNNER_TEST_ENTRIES: props.testEntries ? "on" : "off" });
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

    new CfnOutput(this, "EventsBucketName", { value: bucket.bucketName });
    new CfnOutput(this, "ReactorFunctionName", { value: reactor.functionName });
    new CfnOutput(this, "DispatcherFunctionName", { value: dispatcher.functionName });
  }
}
