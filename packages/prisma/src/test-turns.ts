import pg from "pg";

/** Any number will do, as long as every suite uses the same one. */
const SUITES_KEY = 860_118;

/** Waits until nobody else holds `key` in this database, then holds it until the returned function is called. Postgres lets go if the process dies. */
export async function takeTurn(databaseUrl: string, key: number): Promise<() => Promise<void>> {
  const client = new pg.Client({ connectionString: databaseUrl });
  await client.connect();
  await client.query("SELECT pg_advisory_lock($1)", [key]);
  return () => client.end();
}

/**
 * Vitest's `globalSetup` for every workspace whose tests use Postgres: one suite at a time. Turbo runs the workspaces'
 * tests side by side on one database, where Postgres can abort a serializable transaction because of another suite's,
 * over and over, until `serializable` has used up its attempts.
 */
export default async function setup(): Promise<(() => Promise<void>) | undefined> {
  const url = process.env.DATABASE_URL;
  return url ? takeTurn(url, SUITES_KEY) : undefined;
}
