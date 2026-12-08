import { describe, expect, it } from "vitest";
import { validateAutomationConfig } from "./definition.js";
import { actionRegistry, eventRegistry } from "./registry-entries.js";

describe("shipped registry entries", () => {
  it("ship only Prior Art's wait: no test events or stub actions reach the builder", () => {
    expect([...eventRegistry.keys()]).toEqual([]);
    expect([...actionRegistry.keys()]).toEqual(["wait"]);
  });

  it("reject the runner's test-only entries", () => {
    const result = validateAutomationConfig({
      trigger: { eventType: "Maple.Test.Triggered" },
      actions: [{ order: 0, action: { type: "failAlways", message: "x" } }],
    });
    expect(result).toEqual({
      ok: false,
      issues: ['Unknown trigger event type "Maple.Test.Triggered"', 'Unknown action type "failAlways"'],
    });
  });

  it("give wait a positive duration", () => {
    expect(actionRegistry.get("wait")?.params.safeParse({ durationMs: 1000 }).success).toBe(true);
    expect(actionRegistry.get("wait")?.params.safeParse({ durationMs: 0 }).success).toBe(false);
  });
});
