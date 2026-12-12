import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { GetObjectCommand, ListObjectsV2Command, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { mockClient } from "aws-sdk-client-mock";
import { createRunEvent, RUN_FINISHED } from "@maple/schema";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { localFileStore } from "./local-store.js";
import { appendRunEvent, latestRunEvents } from "./run-events.js";
import { s3FileStore } from "./s3-store.js";

const bytes = new Uint8Array([1, 2, 3]);

describe("localFileStore", () => {
  let dir: string;
  beforeEach(async () => void (dir = await mkdtemp(path.join(tmpdir(), "stores-test-"))));
  afterEach(() => rm(dir, { recursive: true }));

  it("puts, lists by prefix and gets", async () => {
    const store = localFileStore(dir);
    await store.put("a/b/1.parquet", bytes);
    await store.put("a/c/2.parquet", bytes);
    expect(await store.list("a/b/")).toEqual(["a/b/1.parquet"]);
    expect(new Uint8Array(await store.get("a/b/1.parquet"))).toEqual(bytes);
  });

  it("lists only the keys between after and before", async () => {
    const store = localFileStore(dir);
    for (const key of ["a/1", "a/2", "a/3", "a/4", "b/2"]) await store.put(key, bytes);
    expect(await store.list("a/", { after: "a/1", before: "a/4" })).toEqual(["a/2", "a/3"]);
    expect(await store.list("a/", { after: "a/2" })).toEqual(["a/3", "a/4"]);
    expect(await store.list("a/", { before: "a/2" })).toEqual(["a/1"]);
  });

  it("says whether a file exists", async () => {
    const store = localFileStore(dir);
    await store.put("a/1", bytes);
    expect(await store.exists("a/1")).toBe(true);
    expect(await store.exists("a/2")).toBe(false);
    expect(await store.exists("none/1")).toBe(false);
  });

  it("lists nothing when the folder does not exist yet", async () => {
    expect(await localFileStore(path.join(dir, "none")).list("a/")).toEqual([]);
  });

  it.each(["../x", "a/../../x", "/etc/x"])("refuses %s, outside its folder", async (key) => {
    await expect(localFileStore(dir).put(key, bytes)).rejects.toThrow(/outside/);
    await expect(localFileStore(dir).get(key)).rejects.toThrow(/outside/);
  });
});

describe("s3FileStore", () => {
  const s3 = mockClient(S3Client);
  beforeEach(() => s3.reset());

  it("lists every page", async () => {
    s3.on(ListObjectsV2Command, { Bucket: "b", Prefix: "p/" }).resolves({ Contents: [{ Key: "p/1" }], NextContinuationToken: "next" });
    s3.on(ListObjectsV2Command, { Bucket: "b", Prefix: "p/", ContinuationToken: "next" }).resolves({ Contents: [{ Key: "p/2" }] });
    expect(await s3FileStore(new S3Client({}), "b").list("p/")).toEqual(["p/1", "p/2"]);
  });

  it("lists only the keys between after and before, and stops paging at before", async () => {
    s3.on(ListObjectsV2Command, { StartAfter: "p/1" }).resolves({ Contents: [{ Key: "p/2" }, { Key: "p/3" }], NextContinuationToken: "next" });
    s3.on(ListObjectsV2Command, { ContinuationToken: "next" }).resolves({ Contents: [{ Key: "p/4" }, { Key: "p/5" }], NextContinuationToken: "never" });
    expect(await s3FileStore(new S3Client({}), "b").list("p/", { after: "p/1", before: "p/4" })).toEqual(["p/2", "p/3"]);
    // The second page held the bound, so it did not ask for a third.
    expect(s3.commandCalls(ListObjectsV2Command)).toHaveLength(2);
    const [first, second] = s3.commandCalls(ListObjectsV2Command).map((call) => call.args[0].input);
    expect(first).toMatchObject({ Prefix: "p/", StartAfter: "p/1", ContinuationToken: undefined });
    // The token carries the start, so the second page asks for no StartAfter.
    expect(second).toMatchObject({ Prefix: "p/", StartAfter: undefined, ContinuationToken: "next" });
  });

  it("says whether a file exists, by listing under its key", async () => {
    s3.on(ListObjectsV2Command, { Prefix: "p/1" }).resolves({ Contents: [{ Key: "p/1" }] });
    s3.on(ListObjectsV2Command, { Prefix: "p/2" }).resolves({ Contents: [{ Key: "p/20" }] });
    s3.on(ListObjectsV2Command, { Prefix: "p/3" }).resolves({});
    const store = s3FileStore(new S3Client({}), "b");
    expect(await store.exists("p/1")).toBe(true);
    // A longer key that starts with this one is another file.
    expect(await store.exists("p/2")).toBe(false);
    expect(await store.exists("p/3")).toBe(false);
    expect(s3.commandCalls(ListObjectsV2Command)[0]!.args[0].input).toMatchObject({ Prefix: "p/1", MaxKeys: 1 });
  });

  it("puts and gets", async () => {
    s3.on(PutObjectCommand).resolves({});
    s3.on(GetObjectCommand).resolves({ Body: { transformToByteArray: async () => bytes } as never });
    const store = s3FileStore(new S3Client({}), "b");
    await store.put("p/1", bytes);
    expect(s3.commandCalls(PutObjectCommand)[0]!.args[0].input).toMatchObject({ Bucket: "b", Key: "p/1", Body: bytes });
    expect(await store.get("p/1")).toEqual(bytes);
  });

  it("gives back the run records written to it", async () => {
    const files = new Map<string, Uint8Array>();
    s3.on(PutObjectCommand).callsFake(({ Key, Body }) => void files.set(Key, Body));
    s3.on(ListObjectsV2Command).callsFake(({ Prefix }) => ({ Contents: [...files.keys()].filter((key) => key.startsWith(Prefix)).map((Key) => ({ Key })) }));
    s3.on(GetObjectCommand).callsFake(({ Key }) => ({ Body: { transformToByteArray: async () => files.get(Key) } }));
    const store = s3FileStore(new S3Client({}), "b");
    const ids = { householdId: "0190a000-0000-7000-8000-000000000001", automationId: "0190a000-0000-7000-8000-000000000002" };
    const time = "2026-12-12T14:00:00.000Z";
    const event = createRunEvent({ ...ids, runId: "0190a000-0000-7000-8000-000000000101" }, 0, time, RUN_FINISHED, { status: "done", error: null });
    await appendRunEvent(store, event, time);
    expect(await latestRunEvents(store, { ...ids, limit: 1 })).toEqual([event]);
  });
});
