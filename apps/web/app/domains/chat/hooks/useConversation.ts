import { createMessage, PERMISSIONS, type Message } from "@maple/schema";
import { useCallback, useContext } from "react";
import { useSession } from "~/domains/identity";
import { ConversationContext } from "./conversationContext";

/** The one family conversation. Nobody replies yet. Must be used inside ConversationProvider. */
export function useConversation(): { messages: Message[]; send: (body: string) => boolean } {
  const conversation = useContext(ConversationContext);
  if (conversation === null) throw new Error("useConversation must be used inside ConversationProvider");
  const { session, can } = useSession();
  const { messages, append } = conversation;

  const send = useCallback(
    (body: string) => {
      if (!can(PERMISSIONS.CREATE_MESSAGE_SELF)) return false;
      const message = createMessage({
        id: crypto.randomUUID(),
        authorMemberId: session.memberId,
        body,
        sentAt: new Date(),
      });
      if (message === null) return false;
      append(message);
      return true;
    },
    [can, session.memberId, append],
  );

  return { messages, send };
}
