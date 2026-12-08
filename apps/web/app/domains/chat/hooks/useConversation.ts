import { createMessage, PERMISSIONS, type Message } from "@maple/schema";
import { useCallback, useState } from "react";
import { useSession } from "~/domains/identity";

/** The one family conversation, held in memory. Nobody replies yet. */
export function useConversation(): { messages: Message[]; send: (body: string) => boolean } {
  const { session, can } = useSession();
  const [messages, setMessages] = useState<Message[]>([]);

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
      setMessages((previous) => [...previous, message]);
      return true;
    },
    [can, session.memberId],
  );

  return { messages, send };
}
