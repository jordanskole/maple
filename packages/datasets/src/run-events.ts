import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { DuckDBInstance, type DuckDBConnection } from "@duckdb/node-api";
import { CloudEventSchema, type CloudEvent } from "@maple/schema";
import type { FileStore } from "./file-store.js";

/** One column per attribute, all text; `data` is JSON text. */
const COLUMNS = Object.keys(CloudEventSchema.shape) as Array<keyof CloudEvent>;
const READS_AT_ONCE = 20;

let instance: Promise<DuckDBInstance> | undefined;

/** Run `work` with a DuckDB connection and a new, empty temporary folder, both gone afterwards. */
async function withDuckDb<T>(work: (connection: DuckDBConnection, dir: string) => Promise<T>): Promise<T> {
  instance ??= DuckDBInstance.create(":memory:").catch((error: unknown) => {
    instance = undefined;
    throw error;
  });
  const connection = await (await instance).connect();
  const dir = await mkdtemp(path.join(tmpdir(), "maple-datasets-"));
  try {
    return await work(connection, dir);
  } finally {
    connection.closeSync();
    await rm(dir, { recursive: true, force: true });
  }
}

const sqlText = (value: string) => `'${value.replaceAll("'", "''")}'`;

const automationPrefix = (householdId: string, automationId: string) =>
  `automation-run-events/household=${householdId}/scope=household/automation=${automationId}/`;

/**
 * Where a record goes. Dated by the run's start, not the record's own time, so a
 * run's files stay together however long it lasts. `runStartedAt` is the time of the
 * run's first record. The caller saves it once and passes the same value for every
 * record, retries included: another value would put the record in another folder.
 */
export function runEventKey(event: CloudEvent, runStartedAt: string): string {
  const { householdid, automationid, subject, sequence } = event;
  // The run's id is a folder name, so nothing that could change the path.
  if (!automationid || !subject || !/^[\w-]+$/.test(subject) || !sequence) throw new Error(`"${event.id}" is not a run record`);
  const start = new Date(runStartedAt).toISOString();
  return `${automationPrefix(householdid, automationid)}date=${start.slice(0, 10)}/run=${start.replaceAll(":", "-")}-${subject}/${sequence}.parquet`;
}

/**
 * Add one record. Parquet files can't be appended to, so each record is its own
 * file and the dataset grows by files; writing the same record again replaces its file.
 */
export async function appendRunEvent(store: FileStore, event: CloudEvent, runStartedAt: string): Promise<void> {
  const key = runEventKey(event, runStartedAt);
  const body = await withDuckDb(async (connection, dir) => {
    const file = path.join(dir, "record.parquet");
    const values = COLUMNS.map((name) =>
      name === "data" ? (JSON.stringify(event.data) ?? "null") : ((event[name] as string | undefined) ?? null),
    );
    const columns = COLUMNS.map((name, i) => `$${i + 1}::varchar as "${name}"`).join(", ");
    // A temporary table belongs to this connection, so writes at the same time don't meet.
    await connection.run(`create temp table record as select ${columns}`, values);
    await connection.run(`copy record to ${sqlText(file)} (format parquet)`);
    return readFile(file);
  });
  await store.put(key, body);
}

function toEvent(row: Record<string, unknown>): CloudEvent[] {
  const attributes = Object.fromEntries(Object.entries(row).filter(([, value]) => value !== null));
  try {
    const parsed = CloudEventSchema.safeParse({ ...attributes, data: JSON.parse(String(row.data ?? "null")) });
    if (parsed.success) return [parsed.data];
  } catch {
    // Its data isn't JSON: skipped below, like any other record that isn't an event.
  }
  console.warn(`[datasets] skipping ${String(row.id)}: not a valid event`);
  return [];
}

/**
 * The records of an automation's latest `limit` runs: newest run first, each run's records in order.
 * It lists every file the automation has, and opens only those of the runs it returns.
 */
export async function latestRunEvents(
  store: FileStore,
  { householdId, automationId, limit }: { householdId: string; automationId: string; limit: number },
): Promise<CloudEvent[]> {
  const runs = new Map<string, string[]>();
  for (const key of await store.list(automationPrefix(householdId, automationId))) {
    const run = path.posix.dirname(key);
    const keys = runs.get(run);
    if (keys) keys.push(key);
    else runs.set(run, [key]);
  }
  // Folder names start with the date and time, so sorting them sorts the runs.
  const latest = [...runs.entries()].sort(([a], [b]) => (a < b ? 1 : -1)).slice(0, limit);
  const keys = latest.flatMap(([, files]) => files.sort());
  if (keys.length === 0) return [];

  return withDuckDb(async (connection, dir) => {
    // Numbered in the order wanted, so the query can sort by file name.
    const files = keys.map((_, i) => path.join(dir, `${String(i).padStart(6, "0")}.parquet`));
    for (let i = 0; i < keys.length; i += READS_AT_ONCE) {
      await Promise.all(
        keys.slice(i, i + READS_AT_ONCE).map(async (key, j) => writeFile(files[i + j]!, await store.get(key))),
      );
    }
    const read = async (some: string[]) => {
      const result = await connection.runAndReadAll(
        `select * exclude (filename) from read_parquet([${some.map(sqlText).join(", ")}], union_by_name = true, hive_partitioning = false, filename = true) order by filename`,
      );
      return result.getRowObjectsJson();
    };
    const rows = await read(files).catch(async (cause: unknown) => {
      // One unreadable file fails the whole query, so read them one by one and leave it out.
      const readable: Awaited<ReturnType<typeof read>> = [];
      for (const [i, file] of files.entries()) {
        try {
          readable.push(...(await read([file])));
        } catch (error) {
          console.warn(`[datasets] skipping ${keys[i]}: ${String(error)}`);
        }
      }
      // Not one could be read, so it is the reader that is broken: an empty log would say there were no runs.
      if (readable.length === 0) throw cause;
      return readable;
    });
    return rows.flatMap(toEvent);
  });
}
