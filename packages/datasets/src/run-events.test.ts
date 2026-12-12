import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { DuckDBInstance } from "@duckdb/node-api";
import { createRunEvent, RUN_FINISHED, RUN_STARTED, type CloudEvent, type RunRef } from "@maple/schema";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { localFileStore } from "./local-store.js";
import { appendRunEvent, latestRunEvents, runEventKey } from "./run-events.js";

const householdId = "0190a000-0000-7000-8000-000000000001";
const automationId = "0190a000-0000-7000-8000-000000000002";
const run = (n: number): RunRef => ({ householdId, automationId, runId: `0190a000-0000-7000-8000-00000000010${n}` });
const START = "2026-12-12T14:00:00.000Z";
const started = (ref: RunRef, time: string, name = "Morning weather"): CloudEvent =>
  createRunEvent(ref, 0, time, RUN_STARTED, { name, version: 1, config: { a: [1, { b: null }] }, eventId: "e", eventSource: "/s", eventType: "Core.Schedule.Fired", eventData: {} });
const finished = (ref: RunRef, time: string): CloudEvent => createRunEvent(ref, 1, time, RUN_FINISHED, { status: "done", error: null });

let dir: string;
beforeEach(async () => void (dir = await mkdtemp(path.join(tmpdir(), "datasets-test-"))));
afterEach(() => rm(dir, { recursive: true }));
const latest = (limit = 50) => latestRunEvents(localFileStore(dir), { householdId, automationId, limit });

describe("runEventKey", () => {
  it("files a record under its household, automation, start date and run", () => {
    expect(runEventKey(createRunEvent(run(1), 2, "2026-12-13T01:00:00.000Z", RUN_FINISHED, { status: "done", error: null }), START)).toBe(
      `automation-run-events/household=${householdId}/scope=household/automation=${automationId}/date=2026-12-12/run=2026-12-12T14-00-00.000Z-${run(1).runId}/000002.parquet`,
    );
  });
});

it.each(["a/b", ".."])("runEventKey refuses %j as a run id: it would break the run's folder", (runId) => {
  expect(() => runEventKey(started({ ...run(1), runId }, START), START)).toThrow("is not a run record");
});

describe("the run-event dataset", () => {
  it("gives back exactly what was written", async () => {
    const events = [started(run(1), START, `It's "☀️" — 'quoted'; drop table x;`), finished(run(1), "2026-12-12T14:00:01.000Z")];
    for (const event of events) await appendRunEvent(localFileStore(dir), event, START);
    expect(await latest()).toEqual(events);
  });

  it("keeps one record when a write is repeated", async () => {
    await appendRunEvent(localFileStore(dir), started(run(1), START), START);
    await appendRunEvent(localFileStore(dir), started(run(1), START), START);
    expect(await latest()).toHaveLength(1);
  });

  it("returns the newest runs first, each in order, up to the limit", async () => {
    const store = localFileStore(dir);
    for (const [n, day] of [[2, "11"], [1, "10"], [3, "12"]] as const) {
      const time = `2026-12-${day}T14:00:00.000Z`;
      // Written out of order on purpose.
      await appendRunEvent(store, finished(run(n), time), time);
      await appendRunEvent(store, started(run(n), time), time);
    }
    expect((await latest(2)).map((event) => [event.subject, event.sequence])).toEqual([
      [run(3).runId, "000000"],
      [run(3).runId, "000001"],
      [run(2).runId, "000000"],
      [run(2).runId, "000001"],
    ]);
  });

  it("is empty before the first run", async () => {
    expect(await latest()).toEqual([]);
  });

  it("does not return another automation's runs", async () => {
    await appendRunEvent(localFileStore(dir), started({ ...run(1), automationId: "0190a000-0000-7000-8000-000000000009" }, START), START);
    expect(await latest()).toEqual([]);
  });

  it("reads a file written before a column existed", async () => {
    const store = localFileStore(dir);
    const old = started(run(1), START);
    const file = path.join(dir, "old.parquet");
    const connection = await (await DuckDBInstance.create()).connect();
    await connection.run(
      `copy (select ${["specversion", "id", "source", "type", "subject", "time", "datacontenttype", "scope", "householdid", "sequence"].map((name) => `'${String(old[name as keyof CloudEvent])}' as ${name}`).join(", ")}, '{}' as data) to '${file}' (format parquet)`,
    );
    await store.put(runEventKey(old, START), await readFile(file));
    await appendRunEvent(store, finished(run(1), START), START);
    const events = await latest();
    expect(events.map((event) => event.automationid)).toEqual([undefined, automationId]);
  });

  it("leaves out a file it can't read, and a record whose data isn't JSON, and keeps the rest", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const store = localFileStore(dir);
    const good = started(run(1), START);
    await appendRunEvent(store, good, START);
    await store.put(runEventKey(finished(run(1), START), START), Buffer.from("not parquet"));
    expect(await latest()).toEqual([good]);

    const file = path.join(dir, "bad.parquet");
    const connection = await (await DuckDBInstance.create()).connect();
    const other = started(run(2), START);
    const attributes = Object.entries(other).filter(([name]) => name !== "data");
    await connection.run(`copy (select ${attributes.map(([name, value]) => `'${String(value)}' as ${name}`).join(", ")}, '{oops' as data) to '${file}' (format parquet)`);
    await store.put(runEventKey(other, START), await readFile(file));
    expect(await latest()).toEqual([good]);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("000001.parquet"));
    expect(warn).toHaveBeenCalledWith(expect.stringContaining(other.id));
    warn.mockRestore();
  });

  it("fails when it can't read any file, rather than say there were no runs", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const store = localFileStore(dir);
    for (const event of [started(run(1), START), finished(run(1), START)]) await store.put(runEventKey(event, START), Buffer.from("not parquet"));
    await expect(latest()).rejects.toThrow();
    warn.mockRestore();
  });

  it("keeps the columns it has: they may be added to, never renamed or removed", async () => {
    await appendRunEvent(localFileStore(dir), started(run(1), START), START);
    const connection = await (await DuckDBInstance.create()).connect();
    const result = await connection.runAndReadAll(`describe select * from read_parquet('${dir}/automation-run-events/**/*.parquet', hive_partitioning = false)`);
    const columns = result.getRowObjectsJson().map((row) => row.column_name);
    expect(columns).toEqual(
      expect.arrayContaining(["specversion", "id", "source", "type", "subject", "time", "datacontenttype", "data", "scope", "householdid", "automationid", "sequence"]),
    );
  });

  it("keeps every record when many are written at once", async () => {
    const refs = Array.from({ length: 10 }, (_, n) => run(n));
    await Promise.all(refs.flatMap((ref) => [started(ref, START, ref.runId), finished(ref, START)]).map((event) => appendRunEvent(localFileStore(dir), event, START)));
    const events = await latest();
    expect(events).toHaveLength(20);
    for (const ref of refs) expect(events).toContainEqual(started(ref, START, ref.runId));
  });

  it("leaves no temporary files behind", async () => {
    // Its own temporary folder, so no other test's files are counted.
    const temporary = await mkdtemp(path.join(tmpdir(), "datasets-tmp-"));
    vi.stubEnv("TMPDIR", temporary);
    await appendRunEvent(localFileStore(dir), started(run(1), START), START);
    await latest();
    vi.unstubAllEnvs();
    expect(await readdir(temporary)).toEqual([]);
    await rm(temporary, { recursive: true });
  });

  it("can be queried as one dataset with a wildcard", async () => {
    await appendRunEvent(localFileStore(dir), finished(run(1), START), START);
    const connection = await (await DuckDBInstance.create()).connect();
    const result = await connection.runAndReadAll(`select data->>'status' as status from read_parquet('${dir}/automation-run-events/**/*.parquet') where type = 'Automation.Run.Finished'`);
    expect(result.getRowObjectsJson()).toEqual([{ status: "done" }]);
  });
});
