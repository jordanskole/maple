import { randomUUID } from "node:crypto";
import { mkdir, readdir, readFile, rename, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import type { FileStore } from "./file-store.js";

/** Files under one folder, for development and tests. */
export function localFileStore(dir: string): FileStore {
  const root = path.resolve(dir);
  const resolve = (key: string): string => {
    const file = path.resolve(root, key);
    if (!file.startsWith(root + path.sep)) throw new Error(`"${key}" is outside the dataset folder`);
    return file;
  };
  return {
    async put(key, body) {
      const file = resolve(key);
      await mkdir(path.dirname(file), { recursive: true });
      // Renamed into place, so a reader never sees half a file.
      const partial = `${file}.${randomUUID()}.partial`;
      await writeFile(partial, body);
      await rename(partial, file);
    },
    async list(prefix, range = {}) {
      const folder = resolve(prefix);
      const entries = await readdir(folder, { recursive: true, withFileTypes: true }).catch((error: NodeJS.ErrnoException) => {
        if (error.code === "ENOENT") return [];
        throw error;
      });
      return entries
        .filter((entry) => entry.isFile() && !entry.name.endsWith(".partial"))
        .map((entry) => path.relative(root, path.join(entry.parentPath, entry.name)).split(path.sep).join("/"))
        .filter((key) => (range.after === undefined || key > range.after) && (range.before === undefined || key < range.before))
        .sort();
    },
    async exists(key) {
      const info = await stat(resolve(key)).catch((error: NodeJS.ErrnoException) => {
        if (error.code === "ENOENT" || error.code === "ENOTDIR") return undefined;
        throw error;
      });
      return info?.isFile() ?? false;
    },
    get: async (key) => readFile(resolve(key)),
  };
}
