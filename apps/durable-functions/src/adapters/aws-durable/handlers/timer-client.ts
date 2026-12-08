import { LambdaClient } from "@aws-sdk/client-lambda";
import { S3Client } from "@aws-sdk/client-s3";
import { createPrismaClient } from "@maple/prisma";
import { loadEnabledDefinitions } from "../../../definitions/prisma-definitions.js";
import { createS3EventStore } from "../../../events/s3-store.js";
import { runTimerClient, type TimerClientDeps } from "../../../timer-client.js";
import { ENV, loadDatabaseUrl, requireEnv } from "../config.js";
import { startNamedExecution } from "../run-control.js";

/** Matches the EventBridge rule's rate in the CDK stack. */
export const TIMER_INTERVAL_MINUTES = 10;

/** The scheduled timer client: a plain Lambda handler, started by an EventBridge rule. */
export function createTimerClientHandler(deps: () => Promise<TimerClientDeps>) {
  return async (event: { time: string }) =>
    runTimerClient({ scheduledAt: new Date(event.time), intervalMinutes: TIMER_INTERVAL_MINUTES }, await deps());
}

let deps: Promise<TimerClientDeps> | undefined;

export const handler = createTimerClientHandler(() => {
  deps ??= loadDatabaseUrl().then((url) => {
    const prisma = createPrismaClient(url);
    const lambda = new LambdaClient({});
    const dispatcherFunction = requireEnv(ENV.dispatcherFunction);
    return {
      loadDefinitions: () => loadEnabledDefinitions(prisma),
      events: createS3EventStore(new S3Client({}), requireEnv(ENV.eventsBucket)),
      startDispatcher: async (name, input) => {
        await startNamedExecution(lambda, dispatcherFunction, name, input);
      },
    };
  });
  return deps;
});
