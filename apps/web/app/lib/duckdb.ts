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

/** DuckDB's worker is gone, and its tables with it. `openDuckDb` starts a new, empty one. */
export class DuckDbStoppedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DuckDbStoppedError";
  }
}

/** Long enough for 6 MB on a poor connection. */
const START_LIMIT_MS = 3 * 60_000;

/**
 * Starts DuckDB in a worker, from files on our own site: the library's own list of bundles names a CDN. `onStopped` is
 * called if the worker stops, then or later.
 */
async function start(onStopped: () => void): Promise<Sql> {
  const worker = new Worker(new URL(workerUrl, location.href).href);

  // The library never settles what it was asked once its worker stops, or can't load, so that is done here.
  let stopped: DuckDbStoppedError | null = null;
  const waiting = new Set<(error: DuckDbStoppedError) => void>();
  function stop(message: string) {
    if (stopped) return;
    stopped = new DuckDbStoppedError(message);
    worker.terminate();
    for (const reject of waiting) reject(stopped);
    onStopped();
  }
  function unlessStopped<T>(ask: () => Promise<T>): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      if (stopped) return reject(stopped);
      waiting.add(reject);
      void ask()
        .then(resolve, reject)
        .finally(() => waiting.delete(reject));
    });
  }

  worker.addEventListener("error", () => stop("DuckDB's worker stopped"));
  const timer = setTimeout(() => stop("DuckDB took too long to start"), START_LIMIT_MS);
  try {
    const sql = await unlessStopped(async () => {
      // Imported here to stay out of the main bundle, and inside the time limit, since this download can stall too.
      const { AsyncDuckDB, VoidLogger } = await import("@duckdb/duckdb-wasm");
      const db = new AsyncDuckDB(new VoidLogger(), worker);
      await db.instantiate(new URL(wasmUrl, location.href).href);
      return sqlOver(await db.connect());
    });
    return { run: (text, params) => unlessStopped(() => sql.run(text, params)) };
  } catch (error) {
    worker.terminate();
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

let opened: Promise<Sql> | null = null;

/**
 * The page's one DuckDB, in memory, started at the first call. One that failed to start, or has stopped since, is not
 * kept: the next call starts another.
 */
export function openDuckDb(): Promise<Sql> {
  if (opened) return opened;
  const forget = () => {
    if (opened === mine) opened = null;
  };
  const mine = start(forget).catch((error: unknown) => {
    forget();
    throw error;
  });
  opened = mine;
  return mine;
}
