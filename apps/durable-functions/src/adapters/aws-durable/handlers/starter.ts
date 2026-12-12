import { LambdaClient } from "@aws-sdk/client-lambda";
import { createPrismaClient } from "@maple/prisma";
import { loadAutomation } from "../../../definitions/prisma-definitions.js";
import { runStarter, type StarterInput } from "../../../starter.js";
import { cacheUntilRejected, ENV, loadDatabaseUrl, requireEnv } from "../config.js";
import { startNamedExecution } from "../run-control.js";

const loadPrisma = cacheUntilRejected(async () => createPrismaClient(await loadDatabaseUrl()));
const lambda = new LambdaClient({});

/** An ordinary Lambda, called by EventBridge Scheduler and by the API's "Run now". */
export async function handler(input: StarterInput): Promise<{ started: boolean }> {
  const prisma = await loadPrisma();
  return runStarter(input, {
    loadAutomation: (id) => loadAutomation(prisma, id),
    startRun: (name, run) => startNamedExecution(lambda, requireEnv(ENV.reactorFunction), name, run),
    // eslint-disable-next-line @aws/durable-functions/no-non-deterministic-outside-step -- not a durable function, never replayed
    now: () => new Date(),
  });
}
