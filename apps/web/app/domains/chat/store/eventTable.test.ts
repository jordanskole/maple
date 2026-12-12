// @vitest-environment node
import { createRequire } from "node:module";
import path from "node:path";
import { createDuckDB, NODE_RUNTIME, VoidLogger } from "@duckdb/duckdb-wasm/blocking";
import { createMessagePosted, createReaction, type CloudEvent } from "@maple/schema";
import { beforeAll, expect, it } from "vitest";
import { sqlOver, type Sql } from "~/lib/duckdb";
import { createEventTable } from "./eventTable";

const householdId = "0190a000-0000-7000-8000-0000000000ff";
const principalId = "0190a000-0000-7000-8000-000000000001";
const ROOM = "0190a000-0000-7000-8000-00000000000a";
const OTHER_ROOM = "0190a000-0000-7000-8000-00000000000b";
const T0 = Date.parse("2026-12-12T14:00:00.000Z");

const post = (second: number, body = "hi", roomId = ROOM): CloudEvent =>
  createMessagePosted(
    { householdId, roomId, principalId, at: new Date(T0 + second * 1000) },
    { body, parentId: null, clientId: crypto.randomUUID() },
  );

let sql: Sql;
beforeAll(async () => {
  const dist = path.dirname(createRequire(import.meta.url).resolve("@duckdb/duckdb-wasm/dist/duckdb-eh.wasm"));
  const bundle = { mainModule: path.join(dist, "duckdb-eh.wasm"), mainWorker: "" };
  const db = await createDuckDB({ mvp: bundle, eh: bundle }, new VoidLogger(), NODE_RUNTIME);
  await db.instantiate();
  sql = await sqlOver(db.connect());
});

it("works with extension loading off", async () => {
  const settings = await sql.run("SELECT name, value FROM duckdb_settings() WHERE name LIKE 'auto%_known_extensions' ORDER BY name");
  expect(settings).toEqual([
    { name: "autoinstall_known_extensions", value: "false" },
    { name: "autoload_known_extensions", value: "false" },
  ]);
  const table = await createEventTable(sql);
  const first = post(0);
  const second = createReaction({ householdId, roomId: ROOM, principalId, at: new Date(T0 + 1000) }, first.id, true, "👍");
  const elsewhere = post(2, "elsewhere", OTHER_ROOM);
  await table.merge([second, elsewhere, first]);
  expect(await table.ofRoom(ROOM)).toEqual([first, second]);
  expect(await table.ofRoom(OTHER_ROOM)).toEqual([elsewhere]);
});

it("merging an event twice keeps one", async () => {
  const table = await createEventTable(sql);
  const event = post(0);
  await table.merge([event, event]);
  await table.merge([{ ...event, data: "a later copy" }, post(1)]);
  const events = await table.ofRoom(ROOM);
  expect(events).toHaveLength(2);
  expect(events[0]).toEqual(event);
});

it("keeps quotes, newlines and emoji in data", async () => {
  const table = await createEventTable(sql);
  const event = post(0, `It's "☀️" — 'quoted' \\ ? $1;\nsecond line; DROP TABLE chat_events; 👩‍👩‍👧`);
  await table.merge([event]);
  expect(await table.ofRoom(ROOM)).toEqual([event]);
});

it("takes a whole cache at once", async () => {
  const table = await createEventTable(sql);
  const events = Array.from({ length: 2000 }, (_, i) => post(i));
  await table.merge(events);
  expect(await table.ofRoom(ROOM)).toEqual(events);
});

it("takes merges asked for together", async () => {
  const table = await createEventTable(sql);
  await Promise.all([table.merge([post(0)]), table.merge([post(1)]), table.merge([])]);
  expect(await table.ofRoom(ROOM)).toHaveLength(2);
});

it("a merge that fails keeps nothing of itself, and the next one works", async () => {
  const table = await createEventTable(sql);
  // An id is required, so this row is refused after the good ones went in.
  const bad = { ...post(1), id: null as unknown as string };
  const many = Array.from({ length: 300 }, (_, i) => post(i));
  await expect(table.merge([...many, bad])).rejects.toThrow();
  expect(await table.ofRoom(ROOM)).toEqual([]);
  await table.merge([post(2)]);
  expect(await table.ofRoom(ROOM)).toHaveLength(1);
});

it("keepRooms deletes every other room's events", async () => {
  const table = await createEventTable(sql);
  await table.merge([post(0), post(1, "elsewhere", OTHER_ROOM)]);
  await table.keepRooms([ROOM]);
  expect(await table.ofRoom(ROOM)).toHaveLength(1);
  expect(await table.ofRoom(OTHER_ROOM)).toEqual([]);
  await table.keepRooms([]);
  expect(await sql.run("SELECT id FROM chat_events")).toEqual([]);
});

it("a new table holds nothing of the one before, which can no longer add to it", async () => {
  const before = await createEventTable(sql);
  await before.merge([post(0)]);
  // Asked for before the next person's table, and after it.
  const late = before.merge([post(1)]);
  const table = await createEventTable(sql);
  await late;
  await before.merge([post(2)]);
  await table.merge([post(3, "mine", OTHER_ROOM)]);
  await before.keepRooms([]);
  expect(await sql.run("SELECT roomid FROM chat_events")).toEqual([{ roomid: OTHER_ROOM }]);
});
