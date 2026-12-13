import type { ApiClient } from "@maple/identity";
import { useEffect, useMemo } from "react";
import { useSession } from "~/domains/identity";
import type { ChatStore } from "../store/chatStore";
import { openChatStore } from "../store/openChatStore";
import { ChatContext, type Drafts } from "./chatContext";
import { createAnswers } from "./useAnswers";

/**
 * The signed-in member's chat, above the pages so it lasts while they move between them. Each member has a store of
 * their own, made in the same render that their name arrives in: nobody sees another's, not even for a frame.
 */
export default function ChatProvider({
  client,
  open = openChatStore,
  children,
}: {
  client: ApiClient;
  open?: (memberId: string, client: ApiClient) => ChatStore;
  children: React.ReactNode;
}) {
  const { memberId } = useSession().session;
  const chat = useMemo(() => {
    const store = open(memberId, client);
    const texts = new Map<string, string>();
    const drafts: Drafts = { get: (place) => texts.get(place), set: (place, text) => void texts.set(place, text) };
    return { store, answers: createAnswers(store, memberId), drafts };
  }, [open, memberId, client]);

  // Strict mode runs this twice: both can start again after a stop.
  useEffect(() => {
    chat.answers.start();
    void chat.store.start();
    return () => {
      chat.answers.stop();
      chat.store.stop();
    };
  }, [chat]);

  return <ChatContext.Provider value={chat}>{children}</ChatContext.Provider>;
}
