import { findMentions, type RunEvent } from "@maple/schema";
import type { AgentListStatus } from "../api/agents";

/** An agent's answer that is still streaming in, or that failed. */
export type PendingReply = {
  runId: string;
  agentId: string;
  text: string;
  tool?: string;
  failed?: boolean;
  /** Shown in place of the agent's name and answer, for a failure no agent owns (`agentId` is empty). */
  notice?: string;
};

export const AGENTS_UNAVAILABLE = "Agents are unavailable right now, so no one answered.";

// Anything shaped like an agent handle (see AgentHandleSchema) after an @.
const HANDLE_CANDIDATE = /@([a-z][a-z0-9-]{1,31})/gi;

/**
 * True when the body mentions something that could be an agent but the agent
 * list hasn't loaded, so nobody can tell whether an agent should answer. Once
 * the list is ready, a mention that isn't an agent is a person or plain text.
 */
export function needsAgentsUnavailableNotice(body: string, status: AgentListStatus): boolean {
  if (status === "ready") return false;
  const candidates = [...body.matchAll(HANDLE_CANDIDATE)].map((match) => (match[1] ?? "").toLowerCase());
  return findMentions(body, candidates).length > 0;
}

/** A failed pending entry carrying the agents-unavailable notice; cleared like any failed reply. */
export function agentsUnavailableReply(runId: string): PendingReply {
  return { runId, agentId: "", text: "", failed: true, notice: AGENTS_UNAVAILABLE };
}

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
