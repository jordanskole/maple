/** An in-memory stand-in for the browser's private file storage, for tests: only what `privateCache` uses. */
export type FakeFolder = { files: Map<string, string>; folders: Map<string, FakeFolder> };

export const fakeFolder = (): FakeFolder => ({ files: new Map(), folders: new Map() });

const missing = () => new DOMException("A requested file or directory could not be found.", "NotFoundError");

export type FakeStorageOptions = {
  /** False for a browser without `createWritable`. */
  canWrite?: boolean;
  /** Awaited inside each `write`, so a test can hold or fail one. */
  onWrite?: () => Promise<void>;
  /** Names that can't be removed, as when another tab has the file open. */
  locked?: Set<string>;
};

function directoryHandle(folder: FakeFolder, options: FakeStorageOptions) {
  return {
    async getDirectoryHandle(name: string, { create = false } = {}) {
      if (!folder.folders.has(name)) {
        if (!create) throw missing();
        folder.folders.set(name, fakeFolder());
      }
      return directoryHandle(folder.folders.get(name)!, options);
    },
    async getFileHandle(name: string, { create = false } = {}) {
      if (!folder.files.has(name)) {
        if (!create) throw missing();
        folder.files.set(name, "");
      }
      const createWritable = async () => {
        // As in a browser: nothing reaches the file until `close`.
        let pending = "";
        return {
          async write(text: string) {
            pending += text;
            await options.onWrite?.();
          },
          async close() {
            folder.files.set(name, pending);
          },
          async abort() {},
        };
      };
      return {
        getFile: async () => ({ text: async () => folder.files.get(name)! }),
        ...(options.canWrite === false ? {} : { createWritable }),
      };
    },
    async removeEntry(name: string) {
      if (options.locked?.has(name)) throw new DOMException("Locked", "NoModificationAllowedError");
      if (!folder.files.delete(name) && !folder.folders.delete(name)) throw missing();
    },
    async *keys() {
      yield* [...folder.files.keys(), ...folder.folders.keys()];
    },
  };
}

/** What `navigator` looks like over `root`. */
export const navigatorWith = (root: FakeFolder, options: FakeStorageOptions = {}) => ({
  storage: { getDirectory: async () => directoryHandle(root, options) },
});

/** Every file's path and text, for a test to compare. */
export function filesIn(folder: FakeFolder, prefix = ""): Record<string, string> {
  return Object.assign(
    Object.fromEntries([...folder.files].map(([name, text]) => [`${prefix}${name}`, text])),
    ...[...folder.folders].map(([name, inner]) => filesIn(inner, `${prefix}${name}/`)),
  );
}
