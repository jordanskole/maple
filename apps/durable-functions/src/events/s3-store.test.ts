import { GetObjectCommand, ListObjectsV2Command, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { mockClient } from "aws-sdk-client-mock";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { makeEvent } from "../../test/fixtures.js";
import { createS3EventStore, eventKey } from "./s3-store.js";

const s3 = mockClient(S3Client);
// The store only calls transformToString() on a body.
const body = (value: string) => ({ transformToString: async () => value }) as never;

beforeEach(() => s3.reset());

describe("S3 event store", () => {
  it("writes an event as JSON under events/{household}/{yyyy}/{mm}/{dd}/{id}.json", async () => {
    const event = makeEvent({ time: "2026-12-08T09:55:00.000Z" });
    s3.on(PutObjectCommand).resolves({});
    await createS3EventStore(new S3Client({}), "bucket").put(event);
    const input = s3.commandCalls(PutObjectCommand)[0]!.args[0].input;
    expect(input.Key).toBe(`events/${event.householdid}/2026/12/08/${event.id}.json`);
    expect(JSON.parse(String(input.Body))).toEqual(event);
    expect(eventKey(event)).toBe(input.Key);
  });

  it("stores only what reading gives back: attributes we don't have are left out", async () => {
    const event = makeEvent();
    s3.on(PutObjectCommand).resolves({});
    await createS3EventStore(new S3Client({}), "bucket").put({ ...event, extra: "x" } as typeof event);
    expect(JSON.parse(String(s3.commandCalls(PutObjectCommand)[0]!.args[0].input.Body))).toEqual(event);
  });

  it("keeps an id with a slash in one key segment", () => {
    expect(eventKey(makeEvent({ id: "a/b", time: "2026-12-08T09:55:00.000Z" }))).toMatch(/\/2026\/12\/08\/a%2Fb\.json$/);
  });

  it("skips an event stored in the format used before CloudEvents, with a warning", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { id, householdid, time, type, data } = makeEvent();
    s3.on(ListObjectsV2Command).resolves({ Contents: [{ Key: "old-format", LastModified: new Date(time) }] });
    s3.on(GetObjectCommand).resolves({ Body: body(JSON.stringify({ id, type, householdId: householdid, occurredAt: time, payload: data })) });
    expect(await createS3EventStore(new S3Client({}), "bucket").listSince(householdid, new Date(time))).toEqual([]);
    expect(warn).toHaveBeenCalledWith("[events] skipping old-format: not a stored event");
    warn.mockRestore();
  });

  it("lists events modified since a time and skips objects that are not events", async () => {
    const good = makeEvent({ time: "2026-12-08T09:55:00.000Z" });
    const since = new Date("2026-12-08T09:20:00Z");
    s3.on(ListObjectsV2Command).resolves({
      Contents: [
        { Key: "good", LastModified: new Date("2026-12-08T09:56:00Z") },
        { Key: "bad", LastModified: new Date("2026-12-08T09:57:00Z") },
        { Key: "old", LastModified: new Date("2026-12-08T09:00:00Z") },
      ],
    });
    s3.on(GetObjectCommand, { Key: "good" }).resolves({ Body: body(JSON.stringify(good)) });
    s3.on(GetObjectCommand, { Key: "bad" }).resolves({ Body: body("{\"nope\":true}") });
    const events = await createS3EventStore(new S3Client({}), "bucket").listSince(good.householdid, since, new Date("2026-12-08T10:00:00Z"));
    expect(events).toEqual([good]);
    expect(s3.commandCalls(GetObjectCommand).map((call) => call.args[0].input.Key)).not.toContain("old");
  });
});
