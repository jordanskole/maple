import { validateAutomationConfig } from "@maple/schema";
import { describe, expect, it } from "vitest";
import { libraries, registries } from "./index.js";

describe("the libraries Maple ships", () => {
  it("have no test entries", () => {
    const entries = [...registries.events.values(), ...registries.actions.values()];
    expect(entries.length).toBeGreaterThan(0);
    for (const entry of entries) expect(`${entry.type} ${entry.label} ${entry.description}`).not.toMatch(/test/i);
    expect(registries.actions.has("logNote")).toBe(false);
  });

  it("give each trigger and action a label", () => {
    expect(registries.events.get("Core.Schedule.Fired")?.label).toBe("On a schedule");
    expect(registries.actions.get("getForecast")?.label).toBe("Get the forecast");
    expect(registries.actions.get("wait")?.label).toBe("Wait");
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
    const zero = registries.actions.get("wait")?.params.safeParse({ durationMs: 0 });
    expect(zero?.error?.issues[0]?.message).toBe("Enter a time longer than 0");
  });
});
