import { GetObjectCommand, ListObjectsV2Command, PutObjectCommand, type S3Client } from "@aws-sdk/client-s3";
import type { FileStore } from "./file-store.js";

export function s3FileStore(s3: S3Client, bucket: string): FileStore {
  return {
    async put(key, body) {
      await s3.send(new PutObjectCommand({ Bucket: bucket, Key: key, Body: body }));
    },
    async list(prefix, { after, before } = {}) {
      const keys: string[] = [];
      let token: string | undefined;
      do {
        const page = await s3.send(
          new ListObjectsV2Command({ Bucket: bucket, Prefix: prefix, StartAfter: token ? undefined : after, ContinuationToken: token }),
        );
        for (const object of page.Contents ?? []) {
          if (!object.Key) continue;
          // Keys come in order, so nothing after this one is in range: no more pages.
          if (before !== undefined && object.Key >= before) return keys;
          keys.push(object.Key);
        }
        token = page.NextContinuationToken;
      } while (token);
      return keys;
    },
    // A listing, not a HeadObject: with no general list permission S3 answers 403, not 404, for a missing file.
    async exists(key) {
      const page = await s3.send(new ListObjectsV2Command({ Bucket: bucket, Prefix: key, MaxKeys: 1 }));
      // The first key under the prefix is the key itself when it exists: it sorts before any longer one.
      return page.Contents?.[0]?.Key === key;
    },
    async get(key) {
      const object = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
      if (!object.Body) throw new Error(`"${key}" has no content`);
      return object.Body.transformToByteArray();
    },
  };
}
