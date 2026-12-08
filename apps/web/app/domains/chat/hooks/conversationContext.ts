import type { Message } from "@maple/schema";
import { createContext } from "react";

export type ConversationContextValue = {
  messages: Message[];
  append: (message: Message) => void;
};

export const ConversationContext = createContext<ConversationContextValue | null>(null);
