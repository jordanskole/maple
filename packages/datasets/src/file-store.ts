/** Where a dataset's files live: S3 when deployed, a folder on this machine in development. */
export interface FileStore {
  /** Write a whole file, replacing any with the same key. */
  put(key: string, body: Uint8Array): Promise<void>;
  /** Every key that starts with `prefix`, which must end in a slash. */
  list(prefix: string): Promise<string[]>;
  get(key: string): Promise<Uint8Array>;
}
