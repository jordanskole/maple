import { useCallback, useContext, useSyncExternalStore } from "react";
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
