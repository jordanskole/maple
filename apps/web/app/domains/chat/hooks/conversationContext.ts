import type { Message } from "@maple/schema";
import { createContext } from "react";
import type { PendingReply } from "./pendingReplies";

export type ConversationContextValue = {
  messages: Message[];
  pending: PendingReply[];
  /** Appends a member's message, then starts a run for each agent it mentions. */
  post: (message: Message) => void;
};

export const ConversationContext = createContext<ConversationContextValue | null>(null);
