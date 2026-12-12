import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { fakeFolder, filesIn, navigatorWith, type FakeFolder, type FakeStorageOptions } from "./fakeStorage";

const ME = "0190a000-0000-7000-8000-000000000001";
const OTHER = "0190a000-0000-7000-8000-000000000002";

let root: FakeFolder;
let cache: typeof import("./privateCache");

function use(options: FakeStorageOptions = {}) {
  vi.stubGlobal("navigator", navigatorWith(root, options));
}

beforeEach(async () => {
  root = fakeFolder();
  use();
  // A new page each time: the module remembers who is signed in.
  vi.resetModules();
  cache = await import("./privateCache");
});
afterEach(() => void vi.unstubAllGlobals());

const texts = () => Object.values(filesIn(root)).sort();

/** A file of `OTHER`'s, left by an earlier session. */
async function leaveOthersFile() {
  await cache.keepOnly(OTHER);
  await cache.writePrivate(OTHER, "chat.json", "theirs");
}

it("reads back what was written, for that member only", async () => {
  await cache.keepOnly(ME);
  await cache.writePrivate(ME, "chat.json", "one");
  await cache.writePrivate(ME, "chat.json", "two");
  expect(await cache.readPrivate(ME, "chat.json")).toBe("two");
  expect(await cache.readPrivate(ME, "other.json")).toBeNull();
  expect(await cache.readPrivate(OTHER, "chat.json")).toBeNull();
});

it("keepOnly(me) leaves my files and deletes others'", async () => {
  await leaveOthersFile();
  root.files.set("not-ours.txt", "someone else's");
  // My own earlier file, beside theirs.
  const folders = [...root.folders.values()][0]!.folders;
  folders.set(ME, { ...fakeFolder(), files: new Map([["chat.json", "mine"]]) });
  await cache.keepOnly(ME);
  expect(texts()).toEqual(["mine", "someone else's"]);
  expect([...folders.keys()]).toEqual([ME]);
});

it("keepOnly(null) deletes everyone's", async () => {
  await leaveOthersFile();
  await cache.keepOnly(null);
  expect(texts()).toEqual([]);
});

it("deletes the rest when one folder can't be deleted, and that one the next time", async () => {
  const locked = new Set([OTHER]);
  use({ locked });
  await leaveOthersFile();
  await cache.keepOnly(ME);
  await cache.writePrivate(ME, "chat.json", "mine");
  await cache.keepOnly(null);
  expect(texts()).toEqual(["theirs"]);
  locked.clear();
  await cache.keepOnly(null);
  expect(texts()).toEqual([]);
});

it("writes for nobody but the member keepOnly last named", async () => {
  await cache.writePrivate(ME, "chat.json", "before anyone is named");
  await cache.keepOnly(ME);
  await cache.writePrivate(OTHER, "chat.json", "theirs");
  await cache.keepOnly(null);
  await cache.writePrivate(ME, "chat.json", "after sign-out");
  expect(filesIn(root)).toEqual({});
});

it("a write begun before sign-out doesn't bring the file back", async () => {
  let release!: () => void;
  const onWrite = vi.fn(() => new Promise<void>((resolve) => (release = resolve)));
  use({ onWrite });
  await cache.keepOnly(ME);
  const writing = cache.writePrivate(ME, "chat.json", "mine");
  await vi.waitFor(() => expect(onWrite).toHaveBeenCalled());
  const leaving = cache.keepOnly(null);
  release();
  await Promise.all([writing, leaving]);
  expect(filesIn(root)).toEqual({});
});

it("a write begun before sign-out is given up even when the folder can't be deleted", async () => {
  let release!: () => void;
  const onWrite = vi.fn(() => new Promise<void>((resolve) => (release = resolve)));
  use({ onWrite, locked: new Set([ME]) });
  await cache.keepOnly(ME);
  const writing = cache.writePrivate(ME, "chat.json", "mine");
  await vi.waitFor(() => expect(onWrite).toHaveBeenCalled());
  const leaving = cache.keepOnly(null);
  release();
  await Promise.all([writing, leaving]);
  expect(texts()).toEqual([""]);
});

it("a write that fails leaves the good file alone", async () => {
  await cache.keepOnly(ME);
  await cache.writePrivate(ME, "chat.json", "good");
  use({ onWrite: () => Promise.reject(new DOMException("Full", "QuotaExceededError")) });
  await cache.writePrivate(ME, "chat.json", "half");
  expect(await cache.readPrivate(ME, "chat.json")).toBe("good");
});

it("does nothing without OPFS", async () => {
  const refuses = { storage: { getDirectory: () => Promise.reject(new DOMException("Private window", "SecurityError")) } };
  for (const navigator of [undefined, {}, { storage: {} }, refuses]) {
    vi.stubGlobal("navigator", navigator);
    await cache.keepOnly(ME);
    await cache.writePrivate(ME, "chat.json", "mine");
    expect(await cache.readPrivate(ME, "chat.json")).toBeNull();
    await cache.keepOnly(null);
  }
});

it("keeps nothing, not even an empty file, where a file can't be written safely", async () => {
  use({ canWrite: false });
  await cache.keepOnly(ME);
  await cache.writePrivate(ME, "chat.json", "mine");
  expect(filesIn(root)).toEqual({});
});
