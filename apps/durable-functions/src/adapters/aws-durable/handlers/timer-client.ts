import { LambdaClient } from "@aws-sdk/client-lambda";
import { S3Client } from "@aws-sdk/client-s3";
import { createPrismaClient } from "@maple/prisma";
import { createPrismaTimerCursor } from "../../../cursor/prisma-cursor.js";
import { loadEnabledDefinitions } from "../../../definitions/prisma-definitions.js";
import { createS3EventStore } from "../../../events/s3-store.js";
import { runTimerClient, type TimerClientDeps } from "../../../timer-client.js";
import { cacheUntilRejected, ENV, loadDatabaseUrl, requireEnv } from "../config.js";
import { startNamedExecution } from "../run-control.js";

/** The scheduled timer client: a plain Lambda handler, started by an EventBridge rule. */
export function createTimerClientHandler(deps: () => Promise<TimerClientDeps>, intervalMinutes: () => number) {
  return async (event: { time: string }) =>
    runTimerClient({ scheduledAt: new Date(event.time), intervalMinutes: intervalMinutes() }, await deps());
}

/** The rule's rate, set by the CDK stack. */
function intervalFromEnv(): number {
  const minutes = Number(requireEnv(ENV.timerIntervalMinutes));
  if (!Number.isInteger(minutes) || minutes <= 0) throw new Error(`${ENV.timerIntervalMinutes} must be a positive whole number`);
  return minutes;
}

export const handler = createTimerClientHandler(
  cacheUntilRejected(async (): Promise<TimerClientDeps> => {
    const prisma = createPrismaClient(await loadDatabaseUrl());
    const lambda = new LambdaClient({});
    const dispatcherFunction = requireEnv(ENV.dispatcherFunction);
    return {
      loadDefinitions: () => loadEnabledDefinitions(prisma),
      events: createS3EventStore(new S3Client({}), requireEnv(ENV.eventsBucket)),
      startDispatcher: async (name, input) => {
        await startNamedExecution(lambda, dispatcherFunction, name, input);
      },
      cursor: createPrismaTimerCursor(prisma, "timer"),
    };
  }),
  intervalFromEnv,
);
