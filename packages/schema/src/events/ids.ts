import { z } from "zod";

// Event ids are UUID v7: the first 48 bits are the time in milliseconds, so ids sort by
// time and an id alone gives the date. Only the server makes them.
const UUID_V7 = /^([0-9a-f]{8})-([0-9a-f]{4})-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

/** An id `eventIdAt` could have made: a lowercase UUID v7. The API takes event ids in this form only, so `timeOfEventId` can read them. */
export const EventIdSchema = z.string().regex(UUID_V7, "Not an event id (a lowercase UUID v7)");

function timePrefix(at: Date): string {
  const ms = at.getTime();
  if (!Number.isSafeInteger(ms) || ms < 0 || ms >= 2 ** 48) throw new RangeError("Not a time a UUID v7 can hold");
  const hex = ms.toString(16).padStart(12, "0");
  return `${hex.slice(0, 8)}-${hex.slice(8)}`;
}

/** A random UUID v7 at that millisecond. */
export function eventIdAt(at: Date): string {
  const bytes = crypto.getRandomValues(new Uint8Array(10));
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  // The variant takes hex[4]; hex[5] onward are free for the digits after it.
  const variant = "89ab"[bytes[2]! >> 4 & 3]!;
  return `${timePrefix(at)}-7${hex.slice(0, 3)}-${variant}${hex.slice(5, 8)}-${hex.slice(8, 20)}`;
}

/** The lowest UUID v7 of that millisecond: every id from `eventIdAt(at)` sorts at or after it. */
export function eventIdFloor(at: Date): string {
  return `${timePrefix(at)}-7000-8000-000000000000`;
}

/** The millisecond an id was made in. Throws if it is not a UUID v7. */
export function timeOfEventId(id: string): Date {
  if (!EventIdSchema.safeParse(id).success) throw new Error(`"${id}" is not a UUID v7`);
  return new Date(Number.parseInt(id.slice(0, 8) + id.slice(9, 13), 16));
}
