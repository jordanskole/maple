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

type FinalRunEvent = Extract<RunEvent, { type: "final" }>;

/** What a run's final event turns its pending reply into. */
export type ReplyOutcome = { kind: "message"; body: string; cutOff: boolean } | { kind: "failed" };

/**
 * A `complete` final with text becomes the agent's message. An `incomplete`
 * one (it stopped early, e.g. at the token limit) keeps what it said, using
 * the streamed text when the final carries none, and is marked cut off.
 * Anything else, or no text at all, fails.
 */
export function settleReply(reply: PendingReply, event: FinalRunEvent): ReplyOutcome {
  if (event.status === "complete") {
    return event.text.trim() === "" ? { kind: "failed" } : { kind: "message", body: event.text, cutOff: false };
  }
  if (event.status === "incomplete") {
    const body = event.text.trim() !== "" ? event.text : reply.text;
    return body.trim() === "" ? { kind: "failed" } : { kind: "message", body, cutOff: true };
  }
  return { kind: "failed" };
}
