import type { Prisma, PrismaClient } from "./generated/client.js";

/** Prisma's code for a transaction Postgres aborted on a write conflict or deadlock. */
const SERIALIZATION_FAILURE = "P2034";
const MAX_ATTEMPTS = 5;

/**
 * Prisma translates a conflict to P2034 when a query fails, but one Postgres reports only at COMMIT (two transactions
 * that each wrote what the other read) reaches us as the driver adapter's own error.
 */
function isSerializationFailure(error: unknown): boolean {
  const { code, name, cause } = (error ?? {}) as { code?: unknown; name?: unknown; cause?: { kind?: unknown } };
  return code === SERIALIZATION_FAILURE || (name === "DriverAdapterError" && cause?.kind === "TransactionWriteConflict");
}

async function retrySerializationFailures<T>(run: () => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await run();
    } catch (error) {
      if (!isSerializationFailure(error) || attempt >= MAX_ATTEMPTS) throw error;
    }
  }
}

/**
 * Run `run` in a serializable transaction. Postgres aborts one of two conflicting
 * serializable transactions, so this retries it: `run` must be safe to repeat.
 */
export function serializable<T>(prisma: PrismaClient, run: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
  return retrySerializationFailures(() => prisma.$transaction(run, { isolationLevel: "Serializable" }));
}
