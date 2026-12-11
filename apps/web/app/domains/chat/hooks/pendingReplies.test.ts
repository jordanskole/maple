import type { RunEvent } from "@maple/schema";
import { describe, expect, it } from "vitest";
import { applyRunEvent, type PendingReply } from "./pendingReplies";

const start: PendingReply = { runId: "r1", agentId: "a1", text: "" };
const text = (t: string): RunEvent => ({ v: 1, type: "text", text: t });
const tool = (status: "started" | "succeeded" | "failed"): RunEvent => ({
  v: 1,
  type: "tool",
  callId: 1,
  name: "search",
  status,
});

describe("applyRunEvent", () => {
  it("appends text events", () => {
    expect(applyRunEvent(applyRunEvent(start, text("Hel")), text("lo")).text).toBe("Hello");
  });

  it("replaces the text on redact", () => {
    const reply = applyRunEvent({ ...start, text: "secret" }, { v: 1, type: "redact", text: "[redacted]" });
    expect(reply.text).toBe("[redacted]");
  });

  it("sets the tool while it runs and clears it when it finishes", () => {
    const running = applyRunEvent(start, tool("started"));
    expect(running.tool).toBe("search");
    expect(applyRunEvent(running, tool("succeeded")).tool).toBeUndefined();
    expect(applyRunEvent(running, tool("failed")).tool).toBeUndefined();
  });

  it("marks a non-complete final as failed", () => {
    expect(applyRunEvent(start, { v: 1, type: "final", status: "error", text: "" }).failed).toBe(true);
    expect(applyRunEvent(start, { v: 1, type: "final", status: "complete", text: "ok" }).failed).toBeUndefined();
  });
});
