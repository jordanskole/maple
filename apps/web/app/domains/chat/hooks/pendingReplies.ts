import type { RunEvent } from "@maple/schema";

/** An agent's answer that is still streaming in, or that failed. */
export type PendingReply = {
  runId: string;
  agentId: string;
  text: string;
  tool?: string;
  failed?: boolean;
};

export function applyRunEvent(reply: PendingReply, event: RunEvent): PendingReply {
  switch (event.type) {
    case "text":
      return { ...reply, text: reply.text + event.text };
    case "redact":
      return { ...reply, text: event.text };
    case "tool": {
      if (event.status === "started") return { ...reply, tool: event.name };
      const { tool: _tool, ...rest } = reply;
      return rest;
    }
    case "final":
      return event.status === "complete" ? reply : { ...reply, failed: true };
  }
}
