import { describe, expect, it } from "vitest";
import { z } from "zod";
import { defineAction } from "./actions.js";
import { AutomationConfigSchema, MAX_STEP_NAME_LENGTH, validateAutomationConfig } from "./definition.js";
import { createRegistries } from "./library.js";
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

  it("leaves out a param that is undefined, as JSON would", () => {
    const registries = createRegistries([
      {
        name: "test",
        events: [...fakeRegistries.events.values()],
        actions: [
          defineAction({
            type: "noteIt",
            label: "Note it",
            description: "Has an optional param.",
            params: z.object({ text: z.string(), extra: z.object({ a: z.string() }).optional() }),
            permission: "create:automation@household",
            output: z.null(),
            run: async () => null,
          }),
        ],
      },
    ]);
    const result = validateAutomationConfig({ ...valid, actions: [{ order: 0, action: { type: "noteIt", text: "hi", extra: undefined } }] }, registries);
    expect(result.ok && result.config.actions[0]!.action).toStrictEqual({ type: "noteIt", text: "hi" });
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

describe("step names", () => {
  const step = (order: number, type: string, name?: string, extra: Record<string, string | number> = {}) => ({
    order,
    ...(name === undefined ? {} : { name }),
    action: { type, ...extra },
  });
  const config = (...actions: ReturnType<typeof step>[]) => ({ trigger: { eventType: "Test.Thing.Happened" }, actions });

  it("accepts a config with no step names", () => {
    expect(validateAutomationConfig(valid, fakeRegistries).ok).toBe(true);
    const result = validateAutomationConfig(valid, fakeRegistries);
    expect(result.ok && "name" in result.config.actions[0]!).toBe(false);
  });

  it("keeps step names in the parsed config", () => {
    const result = validateAutomationConfig(config(step(0, "fixtureSource", "forecast")), fakeRegistries);
    expect(result.ok && result.config.actions[0]!.name).toBe("forecast");
  });

  it("refuses duplicate, badly cased and reserved step names", () => {
    expect(issuesOf(config(step(0, "fixtureSource", "a"), step(1, "fixtureSource", "a")))).toContain("Step names must be unique");
    expect(issuesOf(config(step(0, "fixtureSource", "Forecast")))).toContain('Step name "Forecast" must be lowerCamelCase');
    expect(issuesOf(config(step(0, "fixtureSource", "my step")))).toContain('Step name "my step" must be lowerCamelCase');
    expect(issuesOf(config(step(0, "fixtureSource", "trigger")))).toContain('"trigger" is not a step name');
    expect(issuesOf(config(step(0, "fixtureSource", "this")))).toContain('"this" is not a step name');
    expect(issuesOf(config(step(0, "fixtureSource", "household")))).toContain('"household" is not a step name');
  });

  it("refuses a step name that is too long", () => {
    const longest = "a".repeat(MAX_STEP_NAME_LENGTH);
    expect(validateAutomationConfig(config(step(0, "fixtureSource", longest)), fakeRegistries).ok).toBe(true);
    expect(issuesOf(config(step(0, "fixtureSource", `${longest}a`)))).toContain("A step name may have at most 40 characters");
    expect(AutomationConfigSchema.safeParse(config(step(0, "fixtureSource", `${longest}a`))).success).toBe(false);
  });

  it("refuses a name that is not text, without throwing", () => {
    const input = { trigger: { eventType: "Test.Thing.Happened" }, actions: [{ order: 0, name: 5, action: { type: "noteIt", text: "x" } }] };
    expect(() => validateAutomationConfig(input, fakeRegistries)).not.toThrow();
    expect(issuesOf(input).length).toBeGreaterThan(0);
  });
});

describe("placeholders", () => {
  const say = (order: number, text: string, name?: string) => ({
    order,
    ...(name === undefined ? {} : { name }),
    action: { type: "fixtureMarkdown", text },
  });
  const source = { order: 0, name: "forecast", action: { type: "fixtureSource" } };
  const nested = { order: 0, name: "teams", action: { type: "fixtureNested" } };
  const config = (...actions: object[]) => ({ trigger: { eventType: "Test.Thing.Happened" }, actions });

  it("accepts a placeholder for an earlier step's result, the trigger's data and its time", () => {
    const input = config(source, say(1, "{{forecast.summary}} {{forecast.high}} {{trigger.n}} {{trigger.time}}"));
    expect(validateAutomationConfig(input, fakeRegistries).ok).toBe(true);
  });

  it("refuses a placeholder for a later step, the same step, or an unnamed one", () => {
    const text = "{{forecast.summary}}";
    expect(issuesOf(config(say(0, text), { ...source, order: 1 }))).toHaveLength(1);
    expect(issuesOf(config(source, say(1, "{{me.summary}}", "me")))).toHaveLength(1);
    expect(issuesOf(config({ order: 0, action: { type: "fixtureSource" } }, say(1, text)))).toHaveLength(1);
  });

  it("goes by order, not by position in the list", () => {
    expect(validateAutomationConfig(config(say(1, "{{forecast.summary}}"), source), fakeRegistries).ok).toBe(true);
  });

  it("refuses a misspelled field with the step and param in the message", () => {
    expect(issuesOf(config(source, say(1, "{{forecast.sumary}}")))).toContain(
      "Action at order 1 (fixtureMarkdown): text: {{forecast.sumary}} isn't a result of an earlier step",
    );
  });

  it("refuses a missing trigger field, and the whole trigger or step", () => {
    expect(issuesOf(config(say(0, "{{trigger.nope}}")))).toHaveLength(1);
    expect(issuesOf(config(source, say(1, "{{forecast}}")))).toHaveLength(1);
  });

  it("refuses a list used as a value, and each over a value", () => {
    expect(issuesOf(config(source, say(1, "{{forecast.items}}")))).toContain(
      "Action at order 1 (fixtureMarkdown): text: {{forecast.items}} is a list: use {{#each}}",
    );
    expect(issuesOf(config(source, say(1, "{{#each forecast.summary}}x{{/each}}")))).toContain(
      "Action at order 1 (fixtureMarkdown): text: {{#each forecast.summary}} needs a list",
    );
  });

  it("checks paths inside each against the list's items", () => {
    const ok = "{{#each forecast.items}}{{this.title}}{{/each}}";
    expect(validateAutomationConfig(config(source, say(1, ok)), fakeRegistries).ok).toBe(true);
    const issues = issuesOf(config(source, say(1, "{{#each forecast.items}}{{this.nope}}{{/each}}")));
    expect(issues).toEqual(["Action at order 1 (fixtureMarkdown): text: {{this.nope}} isn't a result of an earlier step"]);
  });

  it("allows an outer step's result inside each", () => {
    expect(validateAutomationConfig(config(source, say(1, "{{#each forecast.items}}{{forecast.high}}{{/each}}")), fakeRegistries).ok).toBe(true);
  });

  it("checks nested each, with this as a string in the innermost", () => {
    const ok = "{{#each teams.groups}}{{this.name}}{{#each this.people}}{{this}}{{/each}}{{/each}}";
    expect(validateAutomationConfig(config(nested, say(1, ok)), fakeRegistries).ok).toBe(true);
    expect(issuesOf(config(nested, say(1, "{{#each teams.groups}}{{#each this.people}}{{this.x}}{{/each}}{{/each}}")))).toEqual([
      "Action at order 1 (fixtureMarkdown): text: {{this.x}} isn't a result of an earlier step",
    ]);
    expect(issuesOf(config(nested, say(1, "{{#each teams.groups}}{{#each this.nope}}{{this}}{{/each}}{{/each}}")))).toEqual([
      "Action at order 1 (fixtureMarkdown): text: {{#each this.nope}} isn't a result of an earlier step",
    ]);
  });

  it("refuses this outside each, and an object as this", () => {
    expect(issuesOf(config(say(0, "{{this}}")))).toHaveLength(1);
    expect(issuesOf(config(nested, say(1, "{{#each teams.groups}}{{this}}{{/each}}")))).toEqual([
      "Action at order 1 (fixtureMarkdown): text: {{this}} is an object: use {{this.field}}",
    ]);
  });

  it("a placeholder in a number param is refused by its own schema", () => {
    const input = config(source, { order: 1, action: { type: "fixtureMarkdown", text: "x", count: "{{forecast.high}}" } });
    const issues = issuesOf(input);
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatch(/^Action at order 1 \(fixtureMarkdown\): count: /);
  });

  it("reports a template syntax error", () => {
    expect(issuesOf(config(say(0, "{{oops")))).toEqual(["Action at order 0 (fixtureMarkdown): text: Unclosed {{"]);
  });

  it("does not report placeholders against an unregistered trigger", () => {
    const input = { trigger: { eventType: "Other.Thing.Happened" }, actions: [say(0, "{{trigger.n}}")] };
    expect(issuesOf(input)).toEqual(['Unknown trigger event type "Other.Thing.Happened"']);
  });
});
