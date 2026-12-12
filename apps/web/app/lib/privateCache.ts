import { createQueue } from "./queue";

// Files only this device's signed-in person may have, in the browser's private file storage (OPFS):
// `private/<member id>/<name>`. It is a cache, so whatever goes wrong here is silent: the app works without it.

const ROOT = "private";

/** Whom `keepOnly` last named. Nobody else's files are written. */
let owner: string | null = null;

// One at a time, so a file being written is finished or given up before `keepOnly` deletes it.
const inTurn = createQueue();

/** The folder that holds each member's folder. Throws where there is no OPFS, as in some private windows. */
async function openRoot(): Promise<FileSystemDirectoryHandle> {
  return (await navigator.storage.getDirectory()).getDirectoryHandle(ROOT, { create: true });
}

export function readPrivate(memberId: string, name: string): Promise<string | null> {
  return inTurn(async () => {
    try {
      const folder = await (await openRoot()).getDirectoryHandle(memberId);
      return await (await (await folder.getFileHandle(name)).getFile()).text();
    } catch {
      return null;
    }
  });
}

/** Replaces the file whole, or leaves it as it was: what is written reaches it only on `close`. */
export function writePrivate(memberId: string, name: string, text: string): Promise<void> {
  return inTurn(async () => {
    if (owner !== memberId) return;
    try {
      const folder = await (await openRoot()).getDirectoryHandle(memberId, { create: true });
      const file = await folder.getFileHandle(name, { create: true });
      // Missing from some versions of Safari, where the other ways to write could leave half a file.
      if (typeof file.createWritable !== "function") return await folder.removeEntry(name);
      const writable = await file.createWritable();
      try {
        await writable.write(text);
        // They may have signed out meanwhile.
        if (owner !== memberId) throw new Error("No longer theirs to write");
        await writable.close();
      } catch (error) {
        await writable.abort();
        throw error;
      }
    } catch {
      // No cache, then.
    }
  });
}

/**
 * Deletes every other member's folder; null deletes all. From the moment it is called, nothing is written for anyone else.
 * A folder that can't be deleted, such as one another tab is writing in, is tried again at the next call.
 */
export function keepOnly(memberId: string | null): Promise<void> {
  owner = memberId;
  return inTurn(async () => {
    try {
      const root = await openRoot();
      const others: string[] = [];
      for await (const name of root.keys()) if (name !== memberId) others.push(name);
      await Promise.allSettled(others.map((name) => root.removeEntry(name, { recursive: true })));
    } catch {
      // Without OPFS there is nothing to delete.
    }
  });
}
