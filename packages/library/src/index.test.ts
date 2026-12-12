import { validateAutomationConfig } from "@maple/schema";
import { describe, expect, it } from "vitest";
import { libraries, registries } from "./index.js";

describe("the libraries Maple ships", () => {
  it("have no test entries", () => {
    const entries = [...registries.events.values(), ...registries.actions.values()];
    expect(entries.length).toBeGreaterThan(0);
    for (const entry of entries) expect(`${entry.type} ${entry.description}`).not.toMatch(/test/i);
    expect(registries.actions.has("logNote")).toBe(false);
  });

  it("include core, with the schedule trigger and wait", () => {
    expect(libraries.map((library) => library.name)).toContain("core");
    const result = validateAutomationConfig(
      {
        trigger: { eventType: "Core.Schedule.Fired", time: "08:00", timeZone: "America/Chicago" },
        actions: [{ order: 0, action: { type: "wait", durationMs: 1000 } }],
      },
      registries,
    );
    expect(result.ok).toBe(true);
  });

  it("give wait a positive duration", () => {
    expect(registries.actions.get("wait")?.params.safeParse({ durationMs: 0 }).success).toBe(false);
  });
});
