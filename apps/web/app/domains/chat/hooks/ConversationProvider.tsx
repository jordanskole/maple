import { createMessage, findMentions, type Message, type RunEvent } from "@maple/schema";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useAgentList } from "../api/agents";
import { startRun, streamRun } from "../api/runs";
import { ConversationContext } from "./conversationContext";
import {
  agentsUnavailableReply,
  applyRunEvent,
  needsAgentsUnavailableNotice,
  settleReply,
  type PendingReply,
} from "./pendingReplies";

const MAX_RUN_MESSAGES = 50;

/**
 * Holds the conversation above the page routes, so it survives moving
 * between pages. Still in memory only: a reload clears it. Also starts agent
 * runs for mentions and streams their answers in.
 */
export default function ConversationProvider({ children }: { children: React.ReactNode }) {
  const agents = useAgentList();
  const [messages, setMessages] = useState<Message[]>([]);
  const [pending, setPending] = useState<PendingReply[]>([]);
  // Ids of agent messages that stopped early. UI state only: the message schema has no room for it.
  const [cutOffIds, setCutOffIds] = useState<ReadonlySet<string>>(() => new Set());
  const messagesRef = useRef<Message[]>([]);
  const agentsRef = useRef(agents);
  useEffect(() => {
    agentsRef.current = agents;
  }, [agents]);
  const closers = useRef(new Set<() => void>());
  const unmounted = useRef(false);

  useEffect(() => {
    const open = closers.current;
    unmounted.current = false;
    return () => {
      unmounted.current = true;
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
        if (unmounted.current) return;
        setPending((previous) => [...previous, { runId: crypto.randomUUID(), agentId, text: "", failed: true }]);
        return;
      }
      // The chat unmounted while the run was starting: don't open a stream nobody will close.
      if (unmounted.current) return;
      let reply: PendingReply = { runId, agentId, text: "" };
      setPending((previous) => [...previous, reply]);

      const settle = (event: RunEvent) => {
        if (event.type !== "final") {
          reply = applyRunEvent(reply, event);
          const latest = reply;
          updateReply(runId, () => latest);
          return;
        }
        const outcome = settleReply(reply, event);
        const answer =
          outcome.kind === "message"
            ? createMessage({
                id: crypto.randomUUID(),
                authorId: agentId,
                ...(event.agentVersionId !== undefined ? { agentVersionId: event.agentVersionId } : {}),
                body: outcome.body,
                sentAt: new Date(),
              })
            : null;
        if (answer === null) {
          updateReply(runId, (current) => ({ ...current, tool: undefined, failed: true }));
        } else {
          if (outcome.kind === "message" && outcome.cutOff) {
            setCutOffIds((previous) => new Set(previous).add(answer.id));
          }
          appendMessage(answer);
          setPending((previous) => previous.filter((current) => current.runId !== runId));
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
      const { agents: known, status } = agentsRef.current;
      if (needsAgentsUnavailableNotice(message.body, status)) {
        setPending((previous) => [...previous, agentsUnavailableReply(crypto.randomUUID())]);
        return;
      }
      const handles = findMentions(message.body, known.map((agent) => agent.handle));
      const history = messagesRef.current.slice(-MAX_RUN_MESSAGES);
      for (const agent of known.filter((candidate) => handles.includes(candidate.handle))) {
        void runAgent(agent.id, history);
      }
    },
    [appendMessage, runAgent],
  );

  const value = useMemo(() => ({ messages, pending, cutOffIds, post }), [messages, pending, cutOffIds, post]);
  return <ConversationContext.Provider value={value}>{children}</ConversationContext.Provider>;
}
