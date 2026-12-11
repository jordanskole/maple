import type { RunEvent } from "@maple/schema";
import { describe, expect, it } from "vitest";
import {
  AGENTS_UNAVAILABLE,
  agentsUnavailableReply,
  applyRunEvent,
  needsAgentsUnavailableNotice,
  settleReply,
  type PendingReply,
} from "./pendingReplies";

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

describe("settleReply", () => {
  const final = (status: "complete" | "incomplete" | "blocked" | "cancelled" | "error", t: string) =>
    ({ v: 1, type: "final", status, text: t }) as const;
  const streamed: PendingReply = { ...start, text: "Partial ans" };

  it("turns a complete final into a message", () => {
    expect(settleReply(streamed, final("complete", "Full answer"))).toEqual({
      kind: "message",
      body: "Full answer",
      cutOff: false,
    });
  });

  it("fails a complete final with no text", () => {
    expect(settleReply(streamed, final("complete", "  "))).toEqual({ kind: "failed" });
  });

  it("keeps an incomplete final's text, marked cut off", () => {
    expect(settleReply(streamed, final("incomplete", "Partial answer"))).toEqual({
      kind: "message",
      body: "Partial answer",
      cutOff: true,
    });
  });

  it("falls back to the streamed text when an incomplete final has none", () => {
    expect(settleReply(streamed, final("incomplete", ""))).toEqual({ kind: "message", body: "Partial ans", cutOff: true });
  });

  it("fails an incomplete final with no text at all", () => {
    expect(settleReply(start, final("incomplete", ""))).toEqual({ kind: "failed" });
  });

  it.each(["blocked", "cancelled", "error"] as const)("fails a %s final even with text", (status) => {
    expect(settleReply(streamed, final(status, "something"))).toEqual({ kind: "failed" });
  });
});

describe("needsAgentsUnavailableNotice", () => {
  it.each(["loading", "error"] as const)("is true for a mention while the agent list is %s", (status) => {
    expect(needsAgentsUnavailableNotice("@maple what's for dinner?", status)).toBe(true);
    expect(needsAgentsUnavailableNotice("hey @Maple", status)).toBe(true);
  });

  it("is false once the list is ready, whether or not the handle is an agent", () => {
    expect(needsAgentsUnavailableNotice("@maple hi", "ready")).toBe(false);
    expect(needsAgentsUnavailableNotice("@someone hi", "ready")).toBe(false);
  });

  it("is false without a mention", () => {
    expect(needsAgentsUnavailableNotice("no mention here", "error")).toBe(false);
    expect(needsAgentsUnavailableNotice("mail parent@example.com", "error")).toBe(false);
    expect(needsAgentsUnavailableNotice("just an @ sign", "loading")).toBe(false);
  });

  it("builds a failed notice entry", () => {
    expect(agentsUnavailableReply("n1")).toEqual({
      runId: "n1",
      agentId: "",
      text: "",
      failed: true,
      notice: AGENTS_UNAVAILABLE,
    });
  });
});
