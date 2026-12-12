import workerUrl from "@duckdb/duckdb-wasm/dist/duckdb-browser-eh.worker.js?url";
import wasmUrl from "@duckdb/duckdb-wasm/dist/duckdb-eh.wasm?url";

type Row = Record<string, string | null>;

export type Sql = {
  /** One statement, with a `?` for each parameter. Text in, text out: cast anything else to VARCHAR. */
  run(sql: string, params?: readonly (string | null)[]): Promise<Row[]>;
};

/** What `Sql` needs of a connection: the worker's answers later, the blocking one, for tests, at once. */
type Connection = {
  prepare(sql: string): Awaitable<{
    query(...params: (string | null)[]): Awaitable<{ toArray(): { toJSON(): Row }[] }>;
    close(): Awaitable<void>;
  }>;
};
type Awaitable<T> = T | Promise<T>;

/** A connection as `Sql`, which fetches nothing: DuckDB would otherwise load missing features from its own servers. */
export async function sqlOver(connection: Connection): Promise<Sql> {
  const sql: Sql = {
    async run(text, params = []) {
      const statement = await connection.prepare(text);
      try {
        return (await statement.query(...params)).toArray().map((row) => row.toJSON());
      } finally {
        await statement.close();
      }
    },
  };
  await sql.run("SET autoinstall_known_extensions=false");
  await sql.run("SET autoload_known_extensions=false");
  return sql;
}

/** Long enough for 6 MB on a poor connection. */
const START_LIMIT_MS = 3 * 60_000;

/** Starts DuckDB in a worker, from files on our own site: the library's own list of bundles names a CDN. */
async function start(): Promise<Sql> {
  // Imported here to stay out of the main bundle.
  const { AsyncDuckDB, VoidLogger } = await import("@duckdb/duckdb-wasm");
  const worker = new Worker(new URL(workerUrl, location.href).href);
  let timer: ReturnType<typeof setTimeout> | undefined;
  // The library never settles when its worker fails to load, so that and a stalled download are watched for here.
  const broken = new Promise<never>((_, reject) => {
    worker.addEventListener("error", () => reject(new Error("DuckDB's worker stopped")));
    timer = setTimeout(() => reject(new Error("DuckDB took too long to start")), START_LIMIT_MS);
  });
  const ready = async () => {
    const db = new AsyncDuckDB(new VoidLogger(), worker);
    await db.instantiate(new URL(wasmUrl, location.href).href);
    return sqlOver(await db.connect());
  };
  try {
    return await Promise.race([ready(), broken]);
  } catch (error) {
    worker.terminate();
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

let opened: Promise<Sql> | null = null;

/** The page's one DuckDB, in memory, started at the first call. A failed start is not kept: the next call tries again. */
export function openDuckDb(): Promise<Sql> {
  opened ??= start().catch((error: unknown) => {
    opened = null;
    throw error;
  });
  return opened;
}
