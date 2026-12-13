/** Where a dataset's files live: S3 when deployed, a folder on this machine in development. */
export interface FileStore {
  /** Write a whole file, replacing any with the same key. */
  put(key: string, body: Uint8Array): Promise<void>;
  /**
   * Every key that starts with `prefix`, which must end in a slash, in order. With a range,
   * only the keys strictly after `after` and strictly before `before`.
   */
  list(prefix: string, range?: { after?: string; before?: string }): Promise<string[]>;
  /** Whether a file with exactly this key exists. */
  exists(key: string): Promise<boolean>;
  get(key: string): Promise<Uint8Array>;
}
