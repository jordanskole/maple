import {
  UnreadableFilesError,
  chatEventsAfter,
  chatEventsBefore,
  findChatEvent,
  thatFit,
  type FileStore,
  type RoomRef,
} from "@maple/datasets";
import {
  MESSAGE_POSTED,
  MessagePostedDataSchema,
  foldChatEvents,
  timeOfEventId,
  type ChatMessage,
  type ChatPage,
  type CloudEvent,
  type Room,
  type SyncResponse,
} from "@maple/schema";
import { ChatRefusal } from "./refusal.js";
import { readableRoom, readableRooms, type Actor, type ChatDeps, type ReadableRoom } from "./rooms.js";

/** How much of a room an agent is given. */
const HISTORY_MESSAGES = 50;

/** The event that posted a message in this room, or null: another room's, a reaction and a bad id are all null. */
export async function findMessage(store: FileStore, ref: RoomRef, messageId: string): Promise<CloudEvent | null> {
  const event = await findChatEvent(store, ref, messageId);
  return event?.type === MESSAGE_POSTED ? event : null;
}

/** A thread's first message, or null if its file is damaged: one bad file must not stop every room's sync. */
async function findThreadStart(store: FileStore, ref: RoomRef, messageId: string): Promise<CloudEvent | null> {
  try {
    return await findMessage(store, ref, messageId);
  } catch (error) {
    // A store that fails is not a damaged file: the caller has to hear of it.
    if (!(error instanceof UnreadableFilesError)) throw error;
    console.warn(`[chat] leaving out ${messageId}: its file can't be read`);
    return null;
  }
}

/**
 * The first message of each thread that has a reply in `events`, if it isn't there itself.
 * When they don't all fit in an answer, those of the newest replies: a thread without one still opens.
 */
async function threadStarts(store: FileStore, ref: RoomRef, events: readonly CloudEvent[]): Promise<CloudEvent[]> {
  const here = new Set(events.map((event) => event.id));
  const missing = new Set<string>();
  for (const event of events) {
    if (event.type !== MESSAGE_POSTED) continue;
    const parentId = MessagePostedDataSchema.safeParse(event.data).data?.parentId;
    if (parentId && !here.has(parentId)) missing.add(parentId);
  }
  const found = await Promise.all([...missing].map((id) => findThreadStart(store, ref, id)));
  return thatFit(found.filter((event) => event !== null).reverse());
}

async function pageBefore(store: FileStore, { ref, createdAt }: ReadableRoom, range: { before: Date; to?: Date }): Promise<ChatPage> {
  const { events, from, atStart } = await chatEventsBefore(store, ref, { ...range, roomCreatedAt: createdAt });
  return { events, threadStarts: await threadStarts(store, ref, events), from: from.toISOString(), atStart };
}

/** What a sync says of a room besides what the room is. */
type News = Omit<SyncResponse["rooms"][number], keyof Room>;

/** A room's events newer than `last`, or its recent history without one. */
async function newsOf(store: FileStore, room: ReadableRoom, last: string | undefined): Promise<News> {
  const now = new Date();
  try {
    if (last === undefined) return { page: await pageBefore(store, room, { before: now }), events: [], threadStarts: [], more: false };
    const { events, more } = await chatEventsAfter(store, room.ref, last);
    return { page: null, events, threadStarts: await threadStarts(store, room.ref, events), more };
  } catch (error) {
    // A store that fails is not a damaged file: the caller has to hear of it.
    if (!(error instanceof UnreadableFilesError)) throw error;
    console.warn(`[chat] nothing new from room ${room.ref.roomId}: its files can't be read`);
    // A page that reaches back no further than now: an empty one at the start would say that nothing was ever said.
    const page = last === undefined ? { events: [], threadStarts: [], from: now.toISOString(), atStart: false } : null;
    return { page, events: [], threadStarts: [], more: false };
  }
}

/**
 * Every room the actor may read. `after` holds the last event id they have of each: such a
 * room gets what is newer, and any other its recent history. A room in `after` they can't
 * read is left out, like any other. A room whose files can't be read has no news, and the others still do.
 */
export async function syncRooms({ prisma, store }: ChatDeps, actor: Actor, after: Record<string, string>): Promise<SyncResponse> {
  const readable = await readableRooms(prisma, actor);
  const rooms = await Promise.all(readable.map(async (each) => ({ ...each.room, ...(await newsOf(store, each, after[each.room.id])) })));
  return { rooms };
}

/** A room's events before a time, for scrolling back; `to` reaches back at least that far, for an old thread. */
export async function olderEvents(
  { prisma, store }: ChatDeps,
  actor: Actor,
  roomId: string,
  range: { before: Date; to?: Date },
): Promise<ChatPage> {
  return pageBefore(store, await readableRoom(prisma, actor, roomId), range);
}

/**
 * What an agent is given to answer a message: its thread, or for a message in the room the
 * last 50 outside threads, ending at the message itself. Nothing newer, and nothing from
 * another room. The agent has to be able to read the room, like anyone else.
 */
export async function answerContext(
  { prisma, store }: ChatDeps,
  agent: Actor,
  roomId: string,
  messageId: string,
): Promise<{ message: ChatMessage; history: ChatMessage[]; room: Room }> {
  const { room, ref, createdAt } = await readableRoom(prisma, agent, roomId);
  const event = await findMessage(store, ref, messageId);
  // From its own event: a retry's later copy is folded away, but may be the one asked about.
  const message = event && foldChatEvents([event])[0];
  if (!event || !message) throw new ChatRefusal("not-found");

  const threadFrom = message.parentId === null ? undefined : timeOfEventId(message.parentId);
  let events = [event];
  // One millisecond on, because a read stops before `before`.
  let before = new Date(timeOfEventId(event.id).getTime() + 1);
  for (;;) {
    const page = await chatEventsBefore(store, ref, { before, roomCreatedAt: createdAt, to: threadFrom });
    events = [...page.events, ...events];
    const history = historyUpTo(message, events);
    const enough = threadFrom === undefined ? history.length >= HISTORY_MESSAGES : page.from <= threadFrom;
    if (enough || page.atStart) return { message, history: threadFrom === undefined ? history.slice(-HISTORY_MESSAGES) : history, room };
    before = page.from;
  }
}

/** The messages beside this one, in its thread or in the room, ending at it or at the copy of it that the fold kept. */
function historyUpTo(message: ChatMessage, events: readonly CloudEvent[]): ChatMessage[] {
  const folded = foldChatEvents(events);
  const end = folded.findIndex((m) => m.authorId === message.authorId && m.clientId === message.clientId);
  // The fold's parent, not the message's: that one may be a copy folded away too.
  const parentId = folded[end]?.parentId ?? null;
  return folded.slice(0, end + 1).filter((m) => m.parentId === parentId || m.id === parentId);
}
