import { GetObjectCommand, ListObjectsV2Command, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { mockClient } from "aws-sdk-client-mock";
import { beforeEach, describe, expect, it } from "vitest";
import { makeEvent } from "../../test/fixtures.js";
import { createS3EventStore, eventKey } from "./s3-store.js";

const s3 = mockClient(S3Client);
// The store only calls transformToString() on a body.
const body = (value: string) => ({ transformToString: async () => value }) as never;

beforeEach(() => s3.reset());

describe("S3 event store", () => {
  it("writes an event as JSON under events/{household}/{yyyy}/{mm}/{dd}/{id}.json", async () => {
    const event = makeEvent({ occurredAt: "2026-12-08T09:55:00.000Z" });
    s3.on(PutObjectCommand).resolves({});
    await createS3EventStore(new S3Client({}), "bucket").put(event);
    const input = s3.commandCalls(PutObjectCommand)[0]!.args[0].input;
    expect(input.Key).toBe(`events/${event.householdId}/2026/12/08/${event.id}.json`);
    expect(JSON.parse(String(input.Body))).toEqual(event);
    expect(eventKey(event)).toBe(input.Key);
  });

  it("lists events modified since a time and skips objects that are not events", async () => {
    const good = makeEvent({ occurredAt: "2026-12-08T09:55:00.000Z" });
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
    const events = await createS3EventStore(new S3Client({}), "bucket").listSince(good.householdId, since, new Date("2026-12-08T10:00:00Z"));
    expect(events).toEqual([good]);
    expect(s3.commandCalls(GetObjectCommand).map((call) => call.args[0].input.Key)).not.toContain("old");
  });
});
