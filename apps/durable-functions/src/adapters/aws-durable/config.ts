import type { Registries } from "@maple/schema";
import { GetParameterCommand, SSMClient } from "@aws-sdk/client-ssm";
import { createPrismaClient } from "@maple/prisma";
import { defaultActionHandlers, type ActionHandlers } from "../../actions/handlers.js";
import { runnerRegistries } from "../../test-entries.js";
import { createPrismaInstanceStore } from "../../instances/prisma-store.js";
import type { InstanceStore } from "../../instances/store.js";

/** Environment variables a deployed function may read. */
export const ENV = {
  databaseUrl: "DATABASE_URL",
  databaseUrlParameter: "DATABASE_URL_PARAMETER",
  eventsBucket: "EVENTS_BUCKET",
  reactorFunction: "REACTOR_FUNCTION",
  dispatcherFunction: "DISPATCHER_FUNCTION",
  timerIntervalMinutes: "TIMER_INTERVAL_MINUTES",
  testEntries: "RUNNER_TEST_ENTRIES",
} as const;

export function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set`);
  return value;
}

/**
 * Load once per container and reuse the result, but forget a failure so the next
 * invocation tries again (a missing parameter or a throttled call must not stick
 * to a warm container).
 */
export function cacheUntilRejected<T>(load: () => Promise<T>): () => Promise<T> {
  let cached: Promise<T> | undefined;
  return () => {
    cached ??= load().catch((error: unknown) => {
      cached = undefined;
      throw error;
    });
    return cached;
  };
}

/** DATABASE_URL if set (local), else the SecureString parameter named by DATABASE_URL_PARAMETER. */
export const loadDatabaseUrl = cacheUntilRejected(async () => {
  const direct = process.env[ENV.databaseUrl];
  if (direct) return direct;
  const name = requireEnv(ENV.databaseUrlParameter);
  const result = await new SSMClient({}).send(new GetParameterCommand({ Name: name, WithDecryption: true }));
  const value = result.Parameter?.Value;
  if (!value) throw new Error(`Parameter ${name} has no value`);
  return value;
});

/** The Prisma instance store. */
export const loadInstanceStore = cacheUntilRejected(async (): Promise<InstanceStore> =>
  createPrismaInstanceStore(createPrismaClient(await loadDatabaseUrl())),
);

/** The reactor's store, handlers and registries; test entries only when the stack sets RUNNER_TEST_ENTRIES=on. */
export async function loadReactorDeps(): Promise<{ instances: InstanceStore; actions: ActionHandlers; registries: Registries }> {
  const registries = runnerRegistries({ testEntries: process.env[ENV.testEntries] === "on" });
  return { instances: await loadInstanceStore(), actions: defaultActionHandlers, registries };
}
