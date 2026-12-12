import { EventIdSchema, eventIdFloor, timeOfEventId, type CloudEvent } from "@maple/schema";
import { readEventFiles, writeEventFile } from "./events-file.js";
import type { FileStore } from "./file-store.js";

export const CHAT_EVENTS_PREFIX = "chat-events/";

export type RoomRef = { householdId: string; roomId: string };

/** A read takes at most this many events past its cursor or window. `chatEventsAfter` adds its overlap on top. */
const MAX_EVENTS = 500;
/**
 * And at most this much of each part of an answer, as JSON. Lambda sends at most 6 MB, and a browser
 * owed more than that in one answer would ask for it again for ever.
 */
export const MAX_BYTES = 500_000;
/** Two events saved at nearly the same moment can become visible out of order, so a read starts this far back. */
const OVERLAP_MS = 60_000;
const FIRST_WINDOW_MS = 14 * 24 * 60 * 60 * 1000;
const ENOUGH_EVENTS = 50;
const SUFFIX = ".parquet";

// Ids become folder names, so nothing that could change the path. Lowercase only: one room must not get two folders.
const FOLDER_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function roomPrefix({ householdId, roomId }: RoomRef): string {
  if (!FOLDER_ID.test(householdId) || !FOLDER_ID.test(roomId)) throw new Error("A household and a room id must be UUIDs");
  return `${CHAT_EVENTS_PREFIX}household=${householdId}/room=${roomId}/`;
}

/**
 * Where an event goes: `chat-events/household=…/room=…/date=<UTC day>/<id>.parquet`. The date
 * comes from the id, which is a UUID v7. Within a room keys sort by time, so a range of time is a range of keys.
 */
export function chatEventKey(room: RoomRef, eventId: string): string {
  const day = timeOfEventId(eventId).toISOString().slice(0, 10);
  return `${roomPrefix(room)}date=${day}/${eventId}${SUFFIX}`;
}

/** Every key of an id at or after this time sorts after this string, and none before. */
const keyFrom = (room: RoomRef, at: Date): string => chatEventKey(room, eventIdFloor(at)).slice(0, -SUFFIX.length);

const idOfKey = (key: string): string => key.slice(key.lastIndexOf("/") + 1, -SUFFIX.length);

/** The first of these events that fit in `MAX_BYTES` together; always one, so a reader moves forward. */
export function thatFit(events: readonly CloudEvent[]): CloudEvent[] {
  let bytes = 0;
  const end = events.findIndex((event, i) => {
    bytes += Buffer.byteLength(JSON.stringify(event));
    return i > 0 && bytes > MAX_BYTES;
  });
  return end === -1 ? [...events] : events.slice(0, end);
}

/** The last of them that fit, still oldest first. */
const newestThatFit = (events: readonly CloudEvent[]): CloudEvent[] => thatFit([...events].reverse()).reverse();

export async function appendChatEvent(store: FileStore, event: CloudEvent): Promise<void> {
  if (!event.roomid) throw new Error(`"${event.id}" has no room`);
  await writeEventFile(store, chatEventKey({ householdId: event.householdid, roomId: event.roomid }, event.id), event);
}

/**
 * One event, from its room and id alone. Null if there is none, or the id isn't an event id.
 * Throws an `UnreadableFilesError` if its file is damaged.
 */
export async function findChatEvent(store: FileStore, room: RoomRef, eventId: string): Promise<CloudEvent | null> {
  // Ids come from URLs.
  if (!EventIdSchema.safeParse(eventId).success) return null;
  const key = chatEventKey(room, eventId);
  if (!(await store.exists(key))) return null;
  return (await readEventFiles(store, [key]))[0] ?? null;
}

/**
 * Up to 500 events after `eventId`, or fewer when they are large, and those from the 60 seconds
 * before it on top, so a reader always moves forward. `more` is true when events remain after
 * these. The given event may come back too: readers merge by id. It lists every key from there on.
 */
export async function chatEventsAfter(
  store: FileStore,
  room: RoomRef,
  eventId: string,
): Promise<{ events: CloudEvent[]; more: boolean }> {
  const cursor = chatEventKey(room, eventId);
  const keys = await store.list(roomPrefix(room), { after: keyFrom(room, new Date(timeOfEventId(eventId).getTime() - OVERLAP_MS)) });
  const overlap = keys.filter((key) => key <= cursor);
  const newer = keys.filter((key) => key > cursor);
  const read = await readEventFiles(store, [...overlap, ...newer.slice(0, MAX_EVENTS)]);
  const before = read.filter((event) => event.id <= eventId);
  const after = read.filter((event) => event.id > eventId);
  const fitting = thatFit(after);
  return {
    events: [...newestThatFit(before), ...fitting],
    more: newer.length > MAX_EVENTS || fitting.length < after.length,
  };
}

/**
 * The newest events strictly before `before`, from a window that starts 14 days back and
 * doubles until it holds 50 events, passes `to`, or reaches `roomCreatedAt`. `from` is the
 * lower edge of what was read: the next call with `before: from` goes on without a gap. It
 * holds the newest 500, or fewer when they are large.
 */
export async function chatEventsBefore(
  store: FileStore,
  room: RoomRef,
  { before, roomCreatedAt, to }: { before: Date; roomCreatedAt: Date; to?: Date },
): Promise<{ events: CloudEvent[]; from: Date; atStart: boolean }> {
  const prefix = roomPrefix(room);
  const end = keyFrom(room, before);
  let width = FIRST_WINDOW_MS;
  for (;;) {
    const lower = new Date(Math.max(before.getTime() - width, 0));
    // The clocks of the database and the server can differ, so the first message may be dated
    // just before its room: the last listing has no lower bound.
    const reachedStart = lower.getTime() <= roomCreatedAt.getTime() || lower.getTime() === 0;
    const keys = await store.list(prefix, { after: reachedStart ? undefined : keyFrom(room, lower), before: end });
    if (keys.length >= ENOUGH_EVENTS || reachedStart || (to !== undefined && lower.getTime() <= to.getTime())) {
      const wanted = keys.slice(-MAX_EVENTS);
      const read = await readEventFiles(store, wanted);
      const events = newestThatFit(read);
      const oldest = events.length < read.length ? events[0]!.id : wanted.length < keys.length ? idOfKey(wanted[0]!) : null;
      if (oldest !== null) {
        // One millisecond on, so the next read, which stops before `from`, takes in any other event of that millisecond.
        // Limit: if a whole page of events ever shared one millisecond the next read would repeat it. One household can't produce that.
        return { events, from: new Date(timeOfEventId(oldest).getTime() + 1), atStart: false };
      }
      // `before` can be earlier than the room (after a cut inside the clock difference): `from` must not pass it.
      const from = reachedStart ? new Date(Math.min(roomCreatedAt.getTime(), before.getTime())) : lower;
      return { events, from, atStart: reachedStart };
    }
    width *= 2;
  }
}
