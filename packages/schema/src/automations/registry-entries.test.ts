import { describe, expect, it } from "vitest";
import { validateAutomationConfig } from "./definition.js";
import { actionRegistry, eventRegistry } from "./registry-entries.js";

const trigger = { eventType: "Maple.Test.Triggered" };

describe("shipped registry entries", () => {
  it("accept a wait then a logNote", () => {
    const result = validateAutomationConfig({
      trigger,
      actions: [
        { order: 0, action: { type: "wait", durationMs: 1000 } },
        { order: 1, action: { type: "logNote", text: "hi" } },
      ],
    });
    expect(result.ok).toBe(true);
  });

  it("reject a wait of zero", () => {
    const result = validateAutomationConfig({ trigger, actions: [{ order: 0, action: { type: "wait", durationMs: 0 } }] });
    expect(result.ok).toBe(false);
  });

  it("mark the test event and the stubs as test only", () => {
    expect(eventRegistry.get("Maple.Test.Triggered")?.description).toMatch(/^Test only:/);
    expect(actionRegistry.get("logNote")?.description).toMatch(/^Test only:/);
    expect(actionRegistry.get("failAlways")?.description).toMatch(/^Test only:/);
  });
});
