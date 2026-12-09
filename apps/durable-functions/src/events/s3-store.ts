import { GetObjectCommand, ListObjectsV2Command, PutObjectCommand, type S3Client } from "@aws-sdk/client-s3";
import { StoredEventSchema, type StoredEvent } from "@maple/schema";
import type { EventStore } from "./store.js";

const pad = (n: number) => String(n).padStart(2, "0");

function dayPrefix(householdId: string, day: Date): string {
  return `events/${householdId}/${day.getUTCFullYear()}/${pad(day.getUTCMonth() + 1)}/${pad(day.getUTCDate())}/`;
}

/** `events/{householdId}/{yyyy}/{mm}/{dd}/{eventId}.json`, dated by `occurredAt` in UTC. */
export function eventKey(event: StoredEvent): string {
  return `${dayPrefix(event.householdId, new Date(event.occurredAt))}${event.id}.json`;
}

function daysBetween(since: Date, until: Date): Date[] {
  const days: Date[] = [];
  const day = new Date(Date.UTC(since.getUTCFullYear(), since.getUTCMonth(), since.getUTCDate()));
  while (day <= until) {
    days.push(new Date(day));
    day.setUTCDate(day.getUTCDate() + 1);
  }
  return days;
}

/** Events as one JSON object each in S3. */
export function createS3EventStore(s3: S3Client, bucket: string): EventStore {
  return {
    async put(event) {
      await s3.send(
        new PutObjectCommand({
          Bucket: bucket,
          Key: eventKey(StoredEventSchema.parse(event)),
          Body: JSON.stringify(event),
          ContentType: "application/json",
        }),
      );
    },
    async listSince(householdId, since, until = new Date()) {
      const keys: string[] = [];
      for (const day of daysBetween(since, until)) {
        let token: string | undefined;
        do {
          const page = await s3.send(
            new ListObjectsV2Command({ Bucket: bucket, Prefix: dayPrefix(householdId, day), ContinuationToken: token }),
          );
          for (const object of page.Contents ?? []) {
            if (object.Key && object.LastModified && object.LastModified >= since) keys.push(object.Key);
          }
          token = page.NextContinuationToken;
        } while (token);
      }

      const events: StoredEvent[] = [];
      for (const key of keys) {
        const object = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
        const parsed = StoredEventSchema.safeParse(JSON.parse((await object.Body?.transformToString()) ?? "null"));
        if (parsed.success) events.push(parsed.data);
        else console.warn(`[events] skipping ${key}: not a stored event`);
      }
      return events;
    },
  };
}
