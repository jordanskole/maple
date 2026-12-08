import { validateAutomationConfig } from "@maple/schema";
import { describe, expect, it } from "vitest";
import { FAIL, WAIT_SHORT } from "../test/fixtures.js";
import { runnerRegistries } from "./test-entries.js";

describe("runnerRegistries", () => {
  it("adds the test event and stub actions only when asked", () => {
    expect(validateAutomationConfig(FAIL.config, runnerRegistries({ testEntries: true })).ok).toBe(true);
    expect(validateAutomationConfig(WAIT_SHORT.config, runnerRegistries({ testEntries: true })).ok).toBe(true);
    expect(validateAutomationConfig(FAIL.config, runnerRegistries({ testEntries: false })).ok).toBe(false);
  });

  it("marks every test entry as test only", () => {
    const { events, actions } = runnerRegistries({ testEntries: true });
    expect(events.get("Maple.Test.Triggered")?.description).toMatch(/^Test only:/);
    expect(actions.get("logNote")?.description).toMatch(/^Test only:/);
    expect(actions.get("failAlways")?.description).toMatch(/^Test only:/);
  });
});
