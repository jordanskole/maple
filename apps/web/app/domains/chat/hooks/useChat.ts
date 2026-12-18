import { useCallback, useContext, useSyncExternalStore } from "react";
import type { Room } from "@maple/schema";
import type { ChatState, ChatStore } from "../store/chatStore";
import { ChatContext, type Drafts } from "./chatContext";

function useChatContext() {
  const chat = useContext(ChatContext);
  if (chat === null) throw new Error("Chat must be used inside ChatProvider");
  return chat;
}

/** The signed-in member's chat store, for what changes it. Must be used inside ChatProvider. */
export const useChatStore = (): ChatStore => useChatContext().store;

/** The signed-in member's unfinished messages. */
export const useDrafts = (): Drafts => useChatContext().drafts;

/** What chat holds now. */
export function useChat(): ChatState {
  const store = useChatStore();
  return useSyncExternalStore(store.subscribe, store.getState, store.getState);
}

/** How many unread messages there are in all rooms. */
export function useUnread(): number {
  const store = useChatStore();
  const count = useCallback(() => store.getState().rooms.reduce((sum, room) => sum + room.unread, 0), [store]);
  return useSyncExternalStore(store.subscribe, count, count);
}

/**
 * The rooms the signed-in person can read, for a picker outside chat. `isPending` until the first sync has brought
 * them. `isFailed` when chat couldn't open, or couldn't ask for them: `rooms` is then only what it knew already.
 */
export function useRooms(): { rooms: Room[]; isPending: boolean; isFailed: boolean } {
  const { rooms, status, offline, caughtUp } = useChat();
  const isFailed = status === "failed" || (offline && !caughtUp);
  return { rooms, isPending: !caughtUp && !isFailed, isFailed };
}
