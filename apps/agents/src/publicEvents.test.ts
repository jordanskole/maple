import { RunEventSchema } from "@maple/schema";
import type { AgentResult, AgentStreamEvent } from "@strands-agents/sdk";
import { describe, expect, it } from "vitest";
import { createEventMapper, errorFinalEvent, toFinalEvent } from "./publicEvents.js";

const asEvent = (event: unknown) => event as AgentStreamEvent;
const delta = (d: unknown) =>
  asEvent({
    type: "modelStreamUpdateEvent",
    event: { type: "modelContentBlockDeltaEvent", delta: d },
  });
const beforeCall = (toolUseId: string) =>
  asEvent({ type: "beforeToolCallEvent", toolUse: { toolUseId, name: "lookup" } });
const afterCall = (toolUseId: string, status: string) =>
  asEvent({
    type: "afterToolCallEvent",
    toolUse: { toolUseId, name: "lookup" },
    result: { status },
  });
const result = (stopReason: string, content: unknown[]) =>
  ({ stopReason, lastMessage: { content } }) as unknown as AgentResult;

const VERSION_ID = "0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b";

describe("createEventMapper", () => {
  it("maps a text delta to a text event", () => {
    const event = createEventMapper()(delta({ type: "textDelta", text: "Hi" }));
    expect(event).toEqual({ v: 1, type: "text", text: "Hi" });
    expect(RunEventSchema.safeParse(event).success).toBe(true);
  });

  it("maps a citations delta to its generated text", () => {
    const event = createEventMapper()(
      delta({ type: "citationsDelta", citations: [], content: [{ text: "a" }, { text: "b" }] }),
    );
    expect(event).toEqual({ v: 1, type: "text", text: "ab" });
  });

  it("maps an output redaction to a redact event", () => {
    const event = createEventMapper()(
      asEvent({
        type: "modelStreamUpdateEvent",
        event: { type: "modelRedactionEvent", outputRedaction: { replaceContent: "Blocked" } },
      }),
    );
    expect(event).toEqual({ v: 1, type: "redact", text: "Blocked" });
  });

  it("drops reasoning deltas, tool-input deltas and lifecycle events", () => {
    const map = createEventMapper();
    expect(map(delta({ type: "reasoningContentDelta", text: "hmm" }))).toBeUndefined();
    expect(map(delta({ type: "toolUseInputDelta", input: "{}" }))).toBeUndefined();
    expect(map(asEvent({ type: "beforeModelCallEvent" }))).toBeUndefined();
  });

  it("numbers tool calls per run even when the toolUseId repeats", () => {
    const map = createEventMapper();
    expect(map(beforeCall("t1"))).toEqual({
      v: 1,
      type: "tool",
      callId: 1,
      name: "lookup",
      status: "started",
    });
    expect(map(afterCall("t1", "success"))).toMatchObject({ callId: 1, status: "succeeded" });
    const second = map(beforeCall("t1"));
    expect(second).toMatchObject({ callId: 2, status: "started" });
    expect(RunEventSchema.safeParse(second).success).toBe(true);
    expect(map(afterCall("t1", "error"))).toMatchObject({ callId: 2, status: "failed" });
  });
});

describe("toFinalEvent", () => {
  it("joins text blocks and drops reasoning", () => {
    const event = toFinalEvent(
      result("endTurn", [
        { type: "reasoningBlock", text: "secret" },
        { type: "textBlock", text: "Hello, " },
        { type: "citationsBlock", content: [{ text: "world" }] },
      ]),
      VERSION_ID,
    );
    expect(event).toEqual({
      v: 1,
      type: "final",
      status: "complete",
      text: "Hello, world",
      agentVersionId: VERSION_ID,
    });
    expect(RunEventSchema.safeParse(event).success).toBe(true);
  });

  it("sends no text on a blocked final, even if lastMessage holds the original", () => {
    const event = toFinalEvent(
      result("guardrailIntervened", [{ type: "textBlock", text: "original unredacted text" }]),
      VERSION_ID,
    );
    expect(event).toEqual({ v: 1, type: "final", status: "blocked", text: "", agentVersionId: VERSION_ID });
    expect(RunEventSchema.safeParse(event).success).toBe(true);
  });

  it.each([
    ["stopSequence", "complete"],
    ["guardrailIntervened", "blocked"],
    ["contentFiltered", "blocked"],
    ["refusal", "blocked"],
    ["cancelled", "cancelled"],
    ["maxTokens", "incomplete"],
    ["toolUse", "incomplete"],
  ])("maps stop reason %s to %s", (stopReason, status) => {
    expect(toFinalEvent(result(stopReason, []), VERSION_ID).status).toBe(status);
  });
});

describe("errorFinalEvent", () => {
  it("is an error final with no text", () => {
    const event = errorFinalEvent(VERSION_ID);
    expect(event).toEqual({
      v: 1,
      type: "final",
      status: "error",
      text: "",
      agentVersionId: VERSION_ID,
    });
    expect(RunEventSchema.safeParse(event).success).toBe(true);
  });
});
