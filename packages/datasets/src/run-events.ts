import path from "node:path";
import type { CloudEvent } from "@maple/schema";
import { readEventFiles, writeEventFile } from "./events-file.js";
import type { FileStore } from "./file-store.js";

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
  await writeEventFile(store, runEventKey(event, runStartedAt), event);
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
  return readEventFiles(store, keys);
}
