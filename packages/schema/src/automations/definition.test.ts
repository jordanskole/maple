import { describe, expect, it } from "vitest";
import { validateAutomationConfig } from "./definition.js";
import { fakeRegistries } from "./test-fixtures.js";

const valid = {
  trigger: { eventType: "Test.Thing.Happened" },
  actions: [{ order: 0, action: { type: "noteIt", text: "hi" } }],
};

function issuesOf(input: unknown, registries = fakeRegistries): string[] {
  const result = validateAutomationConfig(input, registries);
  if (result.ok) throw new Error("expected validation to fail");
  return result.issues;
}

describe("validateAutomationConfig", () => {
  it("accepts a config whose trigger and actions are registered", () => {
    const result = validateAutomationConfig(valid, fakeRegistries);
    expect(result).toEqual({
      ok: true,
      config: { ...valid, actions: [{ order: 0, action: { type: "noteIt", text: "hi", loud: false } }] },
    });
  });

  it("fills in the defaults of an action's params", () => {
    const config = { ...valid, actions: [{ order: 0, action: { type: "noteIt", text: "hi", loud: undefined } }] };
    const result = validateAutomationConfig(config, fakeRegistries);
    expect(result.ok && result.config.actions[0]!.action).toEqual({ type: "noteIt", text: "hi", loud: false });
  });

  it("accepts a trigger's settings and fills in their defaults", () => {
    const result = validateAutomationConfig({ ...valid, trigger: { eventType: "Test.Clock.Ticked", at: "x" } }, fakeRegistries);
    expect(result.ok && result.config.trigger).toEqual({ eventType: "Test.Clock.Ticked", at: "x", n: 3 });
  });

  it("reports a trigger setting that is missing", () => {
    const issues = issuesOf({ ...valid, trigger: { eventType: "Test.Clock.Ticked" } });
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatch(/^trigger\.at: /);
  });

  it("rejects a config with no actions", () => {
    expect(issuesOf({ ...valid, actions: [] }).length).toBeGreaterThan(0);
  });

  it("rejects duplicate order values", () => {
    const issues = issuesOf({
      ...valid,
      actions: [
        { order: 0, action: { type: "noteIt", text: "a" } },
        { order: 0, action: { type: "noteIt", text: "b" } },
      ],
    });
    expect(issues.some((issue) => issue.includes("order"))).toBe(true);
  });

  it("rejects an action whose params are invalid", () => {
    expect(issuesOf({ ...valid, actions: [{ order: 0, action: { type: "noteIt" } }] }).length).toBeGreaterThan(0);
  });

  it("rejects a trigger that is not Product.Subject.Verb", () => {
    expect(issuesOf({ ...valid, trigger: { eventType: "bad" } }).length).toBeGreaterThan(0);
  });

  it("reports every problem in a config with several faults", () => {
    const issues = issuesOf({
      trigger: { eventType: "bad" },
      actions: [
        { order: 0, action: { type: "nope" } },
        { order: 0, action: { type: "noteIt" } },
      ],
    });
    expect(issues).toContain("trigger.eventType: Trigger event type must be Product.Subject.Verb");
    expect(issues).toContain('Unknown action type "nope"');
    expect(issues).toContain("actions: Each action needs a unique order");
    expect(issues.some((issue) => issue.startsWith("Action at order 0 (noteIt): text:"))).toBe(true);
    expect(issues).toHaveLength(4);
  });

  it("checks registered actions even when the trigger is unknown", () => {
    const issues = issuesOf({
      trigger: { eventType: "Other.Thing.Happened" },
      actions: [{ order: 0, action: { type: "noteIt" } }],
    });
    expect(issues).toContain('Unknown trigger event type "Other.Thing.Happened"');
    expect(issues.some((issue) => issue.startsWith("Action at order 0 (noteIt): text:"))).toBe(true);
  });

  it.each([null, "x", 42, {}])("rejects %j without throwing", (input) => {
    expect(() => validateAutomationConfig(input, fakeRegistries)).not.toThrow();
    expect(issuesOf(input).length).toBeGreaterThan(0);
  });
});
