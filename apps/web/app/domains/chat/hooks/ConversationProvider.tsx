import { createMessage, findMentions, type Message, type RunEvent } from "@maple/schema";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useAgents } from "../api/agents";
import { startRun, streamRun } from "../api/runs";
import { ConversationContext } from "./conversationContext";
import { applyRunEvent, type PendingReply } from "./pendingReplies";

const MAX_RUN_MESSAGES = 50;

/**
 * Holds the conversation above the page routes, so it survives moving
 * between pages. Still in memory only: a reload clears it. Also starts agent
 * runs for mentions and streams their answers in.
 */
export default function ConversationProvider({ children }: { children: React.ReactNode }) {
  const agents = useAgents();
  const [messages, setMessages] = useState<Message[]>([]);
  const [pending, setPending] = useState<PendingReply[]>([]);
  const messagesRef = useRef<Message[]>([]);
  const agentsRef = useRef(agents);
  useEffect(() => {
    agentsRef.current = agents;
  }, [agents]);
  const closers = useRef(new Set<() => void>());

  useEffect(() => {
    const open = closers.current;
    return () => {
      for (const close of open) close();
      open.clear();
    };
  }, []);

  const appendMessage = useCallback((message: Message) => {
    messagesRef.current = [...messagesRef.current, message];
    setMessages(messagesRef.current);
  }, []);

  const updateReply = useCallback((runId: string, change: (reply: PendingReply) => PendingReply) => {
    setPending((previous) => previous.map((reply) => (reply.runId === runId ? change(reply) : reply)));
  }, []);

  const runAgent = useCallback(
    async (agentId: string, history: Message[]) => {
      let runId: string;
      try {
        runId = await startRun({ agentId, messages: history });
      } catch {
        setPending((previous) => [...previous, { runId: crypto.randomUUID(), agentId, text: "", failed: true }]);
        return;
      }
      setPending((previous) => [...previous, { runId, agentId, text: "" }]);

      const settle = (event: RunEvent) => {
        if (event.type !== "final") {
          updateReply(runId, (reply) => applyRunEvent(reply, event));
          return;
        }
        const answer =
          event.status === "complete"
            ? createMessage({
                id: crypto.randomUUID(),
                authorId: agentId,
                ...(event.agentVersionId !== undefined ? { agentVersionId: event.agentVersionId } : {}),
                body: event.text,
                sentAt: new Date(),
              })
            : null;
        if (answer === null) {
          updateReply(runId, (reply) => ({ ...reply, tool: undefined, failed: true }));
        } else {
          appendMessage(answer);
          setPending((previous) => previous.filter((reply) => reply.runId !== runId));
        }
      };
      const close = streamRun(runId, (event) => {
        settle(event);
        if (event.type === "final") closers.current.delete(close);
      });
      closers.current.add(close);
    },
    [appendMessage, updateReply],
  );

  const post = useCallback(
    (message: Message) => {
      // A failed reply stays only until the next message is sent.
      setPending((previous) => previous.filter((reply) => !reply.failed));
      appendMessage(message);
      const known = agentsRef.current;
      const handles = findMentions(message.body, known.map((agent) => agent.handle));
      const history = messagesRef.current.slice(-MAX_RUN_MESSAGES);
      for (const agent of known.filter((candidate) => handles.includes(candidate.handle))) {
        void runAgent(agent.id, history);
      }
    },
    [appendMessage, runAgent],
  );

  const value = useMemo(() => ({ messages, pending, post }), [messages, pending, post]);
  return <ConversationContext.Provider value={value}>{children}</ConversationContext.Provider>;
}
