import type { ChatMessage, RunEvent } from "@maple/schema";

/** An agent's answer that isn't in the room yet: on its way, or failed. */
export type PendingReply = {
  id: string;
  /** Missing until the runner has answered, and for good if it never did. */
  runId?: string;
  agentId: string;
  roomId: string;
  /** The thread it was asked in, which is where the answer is saved too. */
  parentId: string | null;
  /** The message it answers. */
  askedId: string;
  text: string;
  tool?: string;
  /**
   * `answered`: saved, and shown until that message is here. `failed`: there is no run, or it said
   * that it saved nothing. `lost`: the runner couldn't be reached, so an answer may still have been saved.
   */
  status: "answering" | "answered" | "failed" | "lost";
};

export function applyRunEvent(reply: PendingReply, event: RunEvent): PendingReply {
  switch (event.type) {
    case "text":
      return { ...reply, text: reply.text + event.text };
    case "redact":
      return { ...reply, text: event.text };
    case "tool": {
      if (event.status === "started") return { ...reply, tool: event.name };
      return withoutTool(reply);
    }
    case "final": {
      if (event.messageId === undefined) return { ...withoutTool(reply), status: "failed" };
      return { ...withoutTool(reply), text: event.text.trim() || reply.text, status: "answered" };
    }
  }
}

function withoutTool({ tool: _tool, ...reply }: PendingReply): PendingReply {
  return reply;
}

/**
 * Whether a stored message is this answer: the runner saves it with the run's id as its `clientId`. Without one, `lost`
 * means that a run may have begun and nobody can say which, so the agent's next message there is taken for it.
 */
export function isSavedAs(reply: PendingReply, message: ChatMessage): boolean {
  if (message.authorId !== reply.agentId) return false;
  if (reply.runId !== undefined) return message.clientId === reply.runId;
  return reply.status === "lost" && message.parentId === reply.parentId && message.id > reply.askedId;
}
