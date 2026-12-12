import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { GetObjectCommand, ListObjectsV2Command, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { mockClient } from "aws-sdk-client-mock";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { localFileStore } from "./local-store.js";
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

  it("puts and gets", async () => {
    s3.on(PutObjectCommand).resolves({});
    s3.on(GetObjectCommand).resolves({ Body: { transformToByteArray: async () => bytes } as never });
    const store = s3FileStore(new S3Client({}), "b");
    await store.put("p/1", bytes);
    expect(s3.commandCalls(PutObjectCommand)[0]!.args[0].input).toMatchObject({ Bucket: "b", Key: "p/1", Body: bytes });
    expect(await store.get("p/1")).toEqual(bytes);
  });
});
