import { agentsToAnswer, type ChatMessage, type RunEvent } from "@maple/schema";
import { useContext, useSyncExternalStore } from "react";
import { RunRefusedError, startRun, streamRun } from "../api/runs";
import type { ChatState, ChatStore } from "../store/chatStore";
import { ChatContext } from "./chatContext";
import { applyRunEvent, isSavedAs, type PendingReply } from "./pendingReplies";

export type Answers = ReturnType<typeof createAnswers>;

/**
 * Asks agents to answer what this browser posted, and streams their answers until the saved ones are in the store.
 * Kept out of React, like the store it follows, so a saved message and its stream change places in one step.
 */
export function createAnswers(store: ChatStore, memberId: string) {
  let replies: PendingReply[] = [];
  let shown: PendingReply[] = [];
  let sending: ChatState["sending"] = [];
  let unsubscribe = () => {};
  const listeners = new Set<() => void>();
  const closers = new Map<string, () => void>();
  /** `<message> <agent>`, so nobody is asked twice. */
  const asked = new Set<string>();
  /** The runs this browser started: an answer to one of them is no other question's. */
  const runIds = new Set<string>();
  /** The messages taken for an answer whose run nobody knows. Each is taken for one, the first that was asked. */
  const guessed = new Set<string>();

  const messagesIn = (roomId: string) => store.getState().rooms.find((room) => room.id === roomId)?.messages ?? [];

  /** Drops the answers that are stored, in the same step as their messages arrive. */
  function settle() {
    const isStored = (reply: PendingReply) => {
      const isFree = ({ id, clientId }: ChatMessage) => reply.runId !== undefined || !(runIds.has(clientId) || guessed.has(id));
      const saved = messagesIn(reply.roomId).find((message) => isSavedAs(reply, message) && isFree(message));
      if (saved && reply.runId === undefined) guessed.add(saved.id);
      return saved !== undefined;
    };
    const kept = replies.filter((reply) => !isStored(reply));
    for (const { id } of replies) if (!kept.some((reply) => reply.id === id)) close(id);
    replies = kept;
    if (replies.length === shown.length && replies.every((reply, i) => reply === shown[i])) return;
    shown = replies;
    for (const listener of listeners) listener();
  }

  function close(id: string) {
    closers.get(id)?.();
    closers.delete(id);
  }

  function change(id: string, next: (reply: PendingReply) => PendingReply) {
    replies = replies.map((reply) => (reply.id === id ? next(reply) : reply));
    settle();
  }

  async function ask(message: ChatMessage, agentId: string) {
    const key = `${message.id} ${agentId}`;
    if (asked.has(key)) return;
    asked.add(key);
    const { roomId, parentId, id: askedId } = message;
    const id = crypto.randomUUID();
    replies = [...replies, { id, agentId, roomId, parentId, askedId, text: "", status: "answering" }];
    const lost = () => {
      closers.delete(id);
      change(id, (reply) => ({ ...reply, status: "lost" }));
    };
    let runId: string;
    try {
      runId = await startRun({ agentId, roomId, messageId: askedId });
    } catch (error) {
      if (!(error instanceof RunRefusedError)) return lost();
      return change(id, (reply) => ({ ...reply, status: "failed" }));
    }
    runIds.add(runId);
    change(id, (reply) => ({ ...reply, runId }));
    // Stopped while it was starting, or stored already: don't open a stream that nobody will close.
    if (!replies.some((reply) => reply.id === id)) return;
    const onEvent = (event: RunEvent) => {
      if (event.type === "final") closers.delete(id);
      change(id, (reply) => applyRunEvent(reply, event));
    };
    closers.set(id, streamRun(runId, onEvent, lost));
  }

  function onStore() {
    const now = store.getState();
    if (now.sending !== sending) {
      const before = sending;
      sending = now.sending;
      for (const message of sending) {
        if (before.some(({ clientId }) => clientId === message.clientId)) continue;
        // What failed stays only until something more is said there.
        const isOver = (reply: PendingReply) => reply.status === "failed" || reply.status === "lost";
        replies = replies.filter((reply) => !isOver(reply) || reply.roomId !== message.roomId || reply.parentId !== message.parentId);
      }
      // A message of mine is stored when it stops being sent, whether a post, a retry or a sync found that out.
      for (const { clientId, roomId } of before) {
        if (sending.some((message) => message.clientId === clientId)) continue;
        const room = now.rooms.find(({ id }) => id === roomId);
        const stored = room?.messages.find((message) => message.clientId === clientId && message.authorId === memberId);
        if (room && stored) for (const agentId of agentsToAnswer(stored, room.members)) void ask(stored, agentId);
      }
    }
    settle();
  }

  return {
    getState: () => shown,
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    start(): void {
      sending = store.getState().sending;
      unsubscribe = store.subscribe(onStore);
    },
    /** The runs go on and save their answers; only the streams are closed. */
    stop(): void {
      unsubscribe();
      for (const id of closers.keys()) close(id);
      replies = [];
      settle();
    },
  };
}

/** The answers on their way, or failed, in a room (`parentId` null) or in one of its threads. */
export function useAnswers(roomId: string, parentId: string | null): PendingReply[] {
  const chat = useContext(ChatContext);
  if (chat === null) throw new Error("useAnswers must be used inside ChatProvider");
  const all = useSyncExternalStore(chat.answers.subscribe, chat.answers.getState, chat.answers.getState);
  return all.filter((reply) => reply.roomId === roomId && reply.parentId === parentId);
}
