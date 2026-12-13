import {
  CloudEventSchema,
  EventIdSchema,
  MESSAGE_POSTED,
  MessagePostedDataSchema,
  RoomSchema,
  timeOfEventId,
  type CloudEvent,
} from "@maple/schema";
import { z } from "zod";
import { readPrivate, writePrivate } from "~/lib/privateCache";

/** A room as last seen, how far back its events go without a gap, and the last event id a page or a sync brought. */
const CachedRoomSchema = RoomSchema.extend({ from: z.iso.datetime(), atStart: z.boolean(), cursor: EventIdSchema.nullable() });

const CacheFileSchema = z.object({
  v: z.literal(1),
  rooms: z.record(z.uuid(), CachedRoomSchema),
  events: z.array(CloudEventSchema),
});

export type CachedRoom = z.infer<typeof CachedRoomSchema>;
export type CachedChat = { rooms: CachedRoom[]; events: CloudEvent[] };

export type ChatCache = {
  read(): Promise<CachedChat | null>;
  write(chat: CachedChat): Promise<void>;
};

const FILE = "chat.json";
/** Enough for a first screen and some scrolling. A visit starts with all of them in memory. */
const EVENTS_PER_ROOM = 300;

/** One member's chat as last seen on this device. A file that can't be read, or isn't what we write, is no cache. */
export function createChatCache(memberId: string): ChatCache {
  return {
    async read() {
      const text = await readPrivate(memberId, FILE);
      if (text === null) return null;
      try {
        const { rooms, events } = CacheFileSchema.parse(JSON.parse(text));
        return { rooms: Object.values(rooms), events };
      } catch {
        return null;
      }
    },
    async write({ rooms, events }) {
      const trimmed = rooms.map((room) => trim(room, events.filter((event) => event.roomid === room.id)));
      const file: z.infer<typeof CacheFileSchema> = {
        v: 1,
        rooms: Object.fromEntries(trimmed.map(({ room }) => [room.id, room])),
        events: trimmed.flatMap((each) => each.events),
      };
      await writePrivate(memberId, FILE, JSON.stringify(file));
    },
  };
}

const timeOf = (event: CloudEvent) => timeOfEventId(event.id).getTime();

/**
 * The newest 300 events of a room's history, with `from` moved up to what is kept: the rest would otherwise be a gap
 * nobody asks for again. `events` are oldest first. A thread's first message from before `from` is not history, so it
 * stays only for a reply that does.
 */
function trim(room: CachedRoom, events: readonly CloudEvent[]): { room: CachedRoom; events: CloudEvent[] } {
  const from = Date.parse(room.from);
  const history = room.atStart ? events : events.filter((event) => timeOf(event) >= from);
  const kept = history.slice(-EVENTS_PER_ROOM);
  const keptIds = new Set(kept.map((event) => event.id));
  const parents = new Set(kept.map(parentOf));
  const threadStarts = events.filter((event) => parents.has(event.id) && !keptIds.has(event.id));
  // A read stops before `from`, so a millisecond after the oldest kept takes in any other event of that millisecond.
  const cut = kept.length < history.length ? { from: new Date(timeOf(kept[0]!) + 1).toISOString(), atStart: false } : {};
  return { room: { ...room, ...cut }, events: [...threadStarts, ...kept] };
}

function parentOf(event: CloudEvent): string | null {
  return event.type === MESSAGE_POSTED ? (MessagePostedDataSchema.safeParse(event.data).data?.parentId ?? null) : null;
}
