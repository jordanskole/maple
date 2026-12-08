import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { dispatcherExecutionName, reactorExecutionName } from "./execution-name.js";

const definitionId = "019b0000-0000-7000-8000-00000000000a";
const eventId = "019b0000-0000-7000-8000-00000000000b";
const NAME_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

describe("reactorExecutionName", () => {
  it("is reactor- plus a hash of the automation and event ids, within Lambda's 64-character limit", () => {
    const hash = createHash("sha256").update(`${definitionId}:${eventId}`).digest("hex");
    const name = reactorExecutionName(definitionId, eventId);
    expect(name).toBe(`reactor-${hash.slice(0, 56)}`);
    expect(name).toMatch(NAME_PATTERN);
  });

  it("is stable for the same inputs and differs for another event", () => {
    expect(reactorExecutionName(definitionId, eventId)).toBe(reactorExecutionName(definitionId, eventId));
    expect(reactorExecutionName(definitionId, "other")).not.toBe(reactorExecutionName(definitionId, eventId));
  });
});

describe("dispatcherExecutionName", () => {
  it("is dispatch-{householdId}-{epoch seconds}", () => {
    const householdId = "019b0000-0000-7000-8000-00000000000c";
    const name = dispatcherExecutionName(householdId, new Date("2026-12-08T10:00:00Z"));
    expect(name).toBe(`dispatch-${householdId}-1796724000`);
    expect(name).toMatch(NAME_PATTERN);
  });
});
