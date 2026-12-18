import type { ChatMessage, RunEvent } from "@maple/schema";
import { describe, expect, it } from "vitest";
import { applyRunEvent, isSavedAs, type PendingReply } from "./pendingReplies";

const ID = "0190a000-0000-7000-8000-00000000000b";
const start: PendingReply = { id: "r1", agentId: "a1", roomId: "room", parentId: null, askedId: "0190a000", text: "", status: "answering" };
const text = (t: string): RunEvent => ({ v: 1, type: "text", text: t });
const tool = (status: "started" | "succeeded" | "failed"): RunEvent => ({ v: 1, type: "tool", callId: 1, name: "search", status });

describe("applyRunEvent", () => {
  it("appends text events", () => {
    expect(applyRunEvent(applyRunEvent(start, text("Hel")), text("lo")).text).toBe("Hello");
  });

  it("replaces the text on redact", () => {
    expect(applyRunEvent({ ...start, text: "secret" }, { v: 1, type: "redact", text: "[redacted]" }).text).toBe("[redacted]");
  });

  it("sets the tool while it runs and clears it when it finishes", () => {
    const running = applyRunEvent(start, tool("started"));
    expect(running.tool).toBe("search");
    expect(applyRunEvent(running, tool("succeeded")).tool).toBeUndefined();
    expect(applyRunEvent(running, tool("failed")).tool).toBeUndefined();
  });

  it("a final that names the saved message is answered, with the text the stream had if it has none", () => {
    const streamed = { ...start, text: "Tac", tool: "search" };
    expect(applyRunEvent(streamed, { v: 1, type: "final", status: "complete", text: "Tacos", messageId: ID })).toEqual({
      ...start,
      text: "Tacos",
      status: "answered",
    });
    expect(applyRunEvent(streamed, { v: 1, type: "final", status: "incomplete", text: "", messageId: ID })).toMatchObject({ text: "Tac", status: "answered" });
  });

  it.each(["complete", "incomplete", "blocked", "cancelled", "error"] as const)("a %s final that names none has failed", (status) => {
    expect(applyRunEvent({ ...start, text: "Tac" }, { v: 1, type: "final", status, text: "Tacos" })).toMatchObject({ status: "failed", text: "Tac" });
  });
});

describe("isSavedAs", () => {
  const saved: ChatMessage = {
    id: ID,
    roomId: "room",
    authorId: "a1",
    parentId: null,
    clientId: "run1",
    body: "Tacos, maybe?",
    sentAt: "2026-12-12T08:00:00.000Z",
    card: null,
    reactions: [],
  };
  const run = { ...start, runId: "run1" };

  it.each(["answering", "answered", "failed", "lost"] as const)("while %s, is the agent's message that carries the run's id, whatever it says", (status) => {
    expect(isSavedAs({ ...run, status, text: "Something else" }, saved)).toBe(true);
    expect(isSavedAs({ ...run, status, text: "Tacos" }, { ...saved, clientId: "run2" })).toBe(false);
    expect(isSavedAs({ ...run, status }, { ...saved, authorId: "a2" })).toBe(false);
  });

  it("without a run's id, is the agent's next message in the same place, and only if a run may have begun", () => {
    const lost = { ...start, status: "lost" } as const;
    expect(isSavedAs(lost, saved)).toBe(true);
    expect(isSavedAs(lost, { ...saved, authorId: "a2" })).toBe(false);
    expect(isSavedAs(lost, { ...saved, parentId: ID })).toBe(false);
    expect(isSavedAs({ ...lost, askedId: "0190b000" }, saved)).toBe(false);
    expect(isSavedAs({ ...start, status: "failed" }, saved)).toBe(false);
    expect(isSavedAs(start, saved)).toBe(false);
  });
});
