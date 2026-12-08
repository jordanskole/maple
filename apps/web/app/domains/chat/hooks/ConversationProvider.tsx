import type { Message } from "@maple/schema";
import { useCallback, useMemo, useState } from "react";
import { ConversationContext } from "./conversationContext";

/**
 * Holds the conversation above the page routes, so it survives moving
 * between pages. Still in memory only: a reload clears it.
 */
export default function ConversationProvider({ children }: { children: React.ReactNode }) {
  const [messages, setMessages] = useState<Message[]>([]);
  const append = useCallback((message: Message) => {
    setMessages((previous) => [...previous, message]);
  }, []);
  const value = useMemo(() => ({ messages, append }), [messages, append]);
  return <ConversationContext.Provider value={value}>{children}</ConversationContext.Provider>;
}
