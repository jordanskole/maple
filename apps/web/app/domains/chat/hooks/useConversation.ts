import { createMessage, PERMISSIONS, type Message } from "@maple/schema";
import { useCallback, useContext } from "react";
import { useSession } from "~/domains/identity";
import { ConversationContext } from "./conversationContext";
import type { PendingReply } from "./pendingReplies";

/** The one family conversation. Mentioned agents answer. Must be used inside ConversationProvider. */
export function useConversation(): {
  messages: Message[];
  pending: PendingReply[];
  cutOffIds: ReadonlySet<string>;
  send: (body: string) => boolean;
} {
  const conversation = useContext(ConversationContext);
  if (conversation === null) throw new Error("useConversation must be used inside ConversationProvider");
  const { session, can } = useSession();
  const { messages, pending, cutOffIds, post } = conversation;

  const send = useCallback(
    (body: string) => {
      if (!can(PERMISSIONS.CREATE_MESSAGE_SELF)) return false;
      const message = createMessage({
        id: crypto.randomUUID(),
        authorId: session.memberId,
        body,
        sentAt: new Date(),
      });
      if (message === null) return false;
      post(message);
      return true;
    },
    [can, session.memberId, post],
  );

  return { messages, pending, cutOffIds, send };
}
