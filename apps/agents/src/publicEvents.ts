import type { FinalRunEvent, RunEvent } from "@maple/schema";
import type { AgentResult, AgentStreamEvent, ModelStreamEvent } from "@strands-agents/sdk";

/** Turns one Strands event into a public event, or drops it. */
export type EventMapper = (event: AgentStreamEvent) => RunEvent | undefined;

/**
 * Allowlist mapping: every Strands event not listed here is dropped, which covers reasoning,
 * tool input, tool results and lifecycle events. Create one mapper per run: it numbers the
 * run's tool calls (a provider's toolUseId is not unique, and a retried call repeats it).
 */
export function createEventMapper(): EventMapper {
  const runningCalls = new Map<string, number>();
  let lastCallId = 0;
  return (event) => {
    switch (event.type) {
      case "modelStreamUpdateEvent":
        return fromModelEvent(event.event);
      case "beforeToolCallEvent": {
        const callId = ++lastCallId;
        runningCalls.set(event.toolUse.toolUseId, callId);
        return { v: 1, type: "tool", callId, name: event.toolUse.name, status: "started" };
      }
      case "afterToolCallEvent": {
        const callId = runningCalls.get(event.toolUse.toolUseId) ?? ++lastCallId;
        runningCalls.delete(event.toolUse.toolUseId);
        const status = event.result.status === "success" ? "succeeded" : "failed";
        return { v: 1, type: "tool", callId, name: event.toolUse.name, status };
      }
      default:
        return undefined;
    }
  };
}

function fromModelEvent(event: ModelStreamEvent): RunEvent | undefined {
  // A guardrail blocked the output: send the replacement, never the original.
  if (event.type === "modelRedactionEvent") {
    const replacement = event.outputRedaction?.replaceContent;
    if (replacement === undefined) return undefined;
    return { v: 1, type: "redact", text: replacement };
  }
  if (event.type !== "modelContentBlockDeltaEvent") return undefined;
  const { delta } = event;
  if (delta.type === "textDelta") return { v: 1, type: "text", text: delta.text };
  // A cited answer arrives as citation deltas: keep the generated text, drop the sources.
  if (delta.type !== "citationsDelta") return undefined;
  const text = delta.content.map((content) => content.text).join("");
  return text ? { v: 1, type: "text", text } : undefined;
}

const COMPLETE_REASONS = new Set(["endTurn", "stopSequence"]);
const BLOCKED_REASONS = new Set(["guardrailIntervened", "contentFiltered", "refusal"]);

function finalStatus(stopReason: string): FinalRunEvent["status"] {
  if (stopReason === "cancelled") return "cancelled";
  if (COMPLETE_REASONS.has(stopReason)) return "complete";
  if (BLOCKED_REASONS.has(stopReason)) return "blocked";
  return "incomplete";
}

/** The one authoritative final event, built from the agent result. */
export function toFinalEvent(result: AgentResult, agentVersionId: string): FinalRunEvent {
  const status = finalStatus(result.stopReason);
  // A blocked run sends no text: lastMessage is not guaranteed to hold only the redacted replacement.
  if (status === "blocked") return { v: 1, type: "final", status, text: "", agentVersionId };
  // Text and cited text only: toString() and toJSON() also include reasoning.
  const text = result.lastMessage.content
    .flatMap((block) => {
      if (block.type === "textBlock") return [block.text];
      if (block.type === "citationsBlock") return block.content.map((part) => part.text);
      return [];
    })
    .join("");
  return { v: 1, type: "final", status, text, agentVersionId };
}

/**
 * Sent when the model hits its token limit, which Strands throws instead of returning a
 * result. No text: the reader, and the save, keep what was streamed.
 */
export function tokenLimitFinalEvent(agentVersionId: string): FinalRunEvent {
  return { v: 1, type: "final", status: "incomplete", text: "", agentVersionId };
}

/** Sent when the run throws. The error itself stays in the server log. */
export function errorFinalEvent(agentVersionId: string): FinalRunEvent {
  return { v: 1, type: "final", status: "error", text: "", agentVersionId };
}
