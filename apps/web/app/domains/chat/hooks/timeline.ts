import type { ChatMessage, RoomMember } from "@maple/schema";
import { unreadMessages } from "@maple/schema";
import type { RoomView } from "../store/chatStore";

export type TimelineItem =
  | { kind: "message"; message: ChatMessage; replies: number; newReplies: number }
  /** A reply to a message from before what is loaded. `first` is missing only if the API didn't send it. */
  | { kind: "old-thread"; reply: ChatMessage; threadId: string; first: ChatMessage | undefined };

/**
 * What a room shows, oldest first: the messages outside threads, and a row for each reply whose thread begins before
 * the loaded history. `meAtOpen` is me as I was when the room opened, and says what is new, but for `seenLive`, which
 * came while I was reading. `seenThreads` holds the threads opened since, with the newest reply seen in each.
 */
export function timelineOf(
  { messages, from, atStart }: Pick<RoomView, "messages" | "from" | "atStart">,
  meAtOpen: RoomMember | undefined,
  seenThreads: Readonly<Record<string, string>>,
  openThread: string | undefined,
  seenLive: ReadonlySet<string>,
): { items: TimelineItem[]; firstNew: string | null } {
  const fresh = new Set(unreadMessages(messages, meAtOpen).flatMap(({ id }) => (seenLive.has(id) ? [] : id)));
  const byId = new Map(messages.map((message) => [message.id, message]));
  // At the start there is no gap to be on the other side of. The room's first message can be dated just before `from`,
  // which is then when the room was made: two clocks gave those times.
  const isLoaded = (message: ChatMessage | undefined) =>
    message !== undefined && (atStart || Date.parse(message.sentAt) >= Date.parse(from));

  const threads = new Map<string, { replies: number; newReplies: number }>();
  for (const { id, parentId } of messages) {
    if (parentId === null) continue;
    const thread = threads.get(parentId) ?? { replies: 0, newReplies: 0 };
    thread.replies++;
    if (parentId !== openThread && fresh.has(id) && id > (seenThreads[parentId] ?? "")) thread.newReplies++;
    threads.set(parentId, thread);
  }

  const items: TimelineItem[] = [];
  let firstNew: string | null = null;
  for (const message of messages) {
    const { id, parentId } = message;
    if (parentId === null) {
      // An old thread's first message is here for its replies. There may be others between it and the history.
      if (!isLoaded(message)) continue;
      items.push({ kind: "message", message, ...(threads.get(id) ?? { replies: 0, newReplies: 0 }) });
    } else {
      const first = byId.get(parentId);
      if (isLoaded(first)) continue;
      items.push({ kind: "old-thread", reply: message, threadId: parentId, first });
    }
    if (firstNew === null && fresh.has(id)) firstNew = id;
  }
  return { items, firstNew };
}

/** The id of the link to a thread on a message, or on the row of a reply. It gets the focus back when the thread closes. */
export const threadLinkId = (messageId: string) => `thread-${messageId}`;
