import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "./generated/client.js";

export * from "./generated/client.js";
export * from "./appointments.js";
export * from "./apps.js";
export * from "./automations.js";
export * from "./households.js";
export * from "./mailboxes.js";
export * from "./members.js";
export * from "./principals.js";
export * from "./rooms.js";
export * from "./transactions.js";

/** A Prisma client on the given Postgres connection string (default: DATABASE_URL). */
export function createPrismaClient(databaseUrl: string | undefined = process.env.DATABASE_URL): PrismaClient {
  if (!databaseUrl) throw new Error("DATABASE_URL is not set");
  return new PrismaClient({
    adapter: new PrismaPg({ connectionString: databaseUrl }),
    // Never ask Postgres for the legacy column, so the next release's migration can drop it while this one still runs.
    // The generated types still list it; it is always undefined.
    omit: { member: { role: true } },
  });
}
