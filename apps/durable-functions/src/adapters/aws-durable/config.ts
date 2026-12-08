import { GetParameterCommand, SSMClient } from "@aws-sdk/client-ssm";
import { createPrismaClient } from "@maple/prisma";
import { defaultActionHandlers, type ActionHandlers } from "../../actions/handlers.js";
import { createPrismaInstanceStore } from "../../instances/prisma-store.js";
import type { InstanceStore } from "../../instances/store.js";

/** Environment variables a deployed function may read. */
export const ENV = {
  databaseUrl: "DATABASE_URL",
  databaseUrlParameter: "DATABASE_URL_PARAMETER",
  eventsBucket: "EVENTS_BUCKET",
  reactorFunction: "REACTOR_FUNCTION",
  dispatcherFunction: "DISPATCHER_FUNCTION",
} as const;

export function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set`);
  return value;
}

let databaseUrl: Promise<string> | undefined;

/** DATABASE_URL if set (local), else the SecureString parameter named by DATABASE_URL_PARAMETER. Once per container. */
export function loadDatabaseUrl(): Promise<string> {
  databaseUrl ??= (async () => {
    const direct = process.env[ENV.databaseUrl];
    if (direct) return direct;
    const name = requireEnv(ENV.databaseUrlParameter);
    const result = await new SSMClient({}).send(new GetParameterCommand({ Name: name, WithDecryption: true }));
    const value = result.Parameter?.Value;
    if (!value) throw new Error(`Parameter ${name} has no value`);
    return value;
  })();
  return databaseUrl;
}

let instances: Promise<InstanceStore> | undefined;

/** The Prisma instance store, created once per container. */
export function loadInstanceStore(): Promise<InstanceStore> {
  instances ??= loadDatabaseUrl().then((url) => createPrismaInstanceStore(createPrismaClient(url)));
  return instances;
}

export async function loadReactorDeps(): Promise<{ instances: InstanceStore; actions: ActionHandlers }> {
  return { instances: await loadInstanceStore(), actions: defaultActionHandlers };
}
