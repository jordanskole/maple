import { describe, expect, it } from "vitest";
import { defaultStepName, renameStep, STEP_NAME_RULE, stepNameProblem } from "./stepNames.js";
import type { DraftAction } from "./draft.js";
import type { SettingValue } from "./settingsFields.js";

describe("defaultStepName", () => {
  it.each([
    ["getForecast", [], "forecast"],
    ["getAppointments", [], "appointments"],
    ["postMessage", [], "message"],
    ["wait", [], "wait"],
    ["getaway", [], "getaway"],
    ["get", [], "get"],
    ["getForecast", ["forecast"], "forecast2"],
    ["getForecast", ["forecast", "forecast2", "message"], "forecast3"],
    ["getForecast", ["forecast2"], "forecast"],
    // Placeholders use these for something else.
    ["getTrigger", [], "trigger2"],
    ["getThis", [], "this2"],
  ])("calls %s, beside %j, %s", (type, taken, name) => {
    expect(defaultStepName(type, taken)).toBe(name);
  });
});

describe("stepNameProblem", () => {
  it("accepts a name that follows the rule", () => {
    expect(stepNameProblem("morningForecast2", ["forecast"])).toBeNull();
  });

  it.each(["", "Forecast", "2day", "my forecast", "a.b", "naïve", "a-b"])("states the rule for %j", (name) => {
    expect(stepNameProblem(name, [])).toBe(STEP_NAME_RULE);
  });

  it("says when a name is too long", () => {
    expect(stepNameProblem("a".repeat(40), [])).toBeNull();
    expect(stepNameProblem("a".repeat(41), [])).toBe("Use at most 40 characters");
  });

  it("says when a name is taken", () => {
    expect(stepNameProblem("forecast", ["forecast"])).toBe('Another step is called "forecast"');
    expect(stepNameProblem("trigger", [])).toBe('A step can\'t be called "trigger"');
    expect(stepNameProblem("this", [])).toBe('A step can\'t be called "this"');
  });
});

describe("renameStep", () => {
  const card = (text: string): SettingValue => ({ v: 1, blocks: [{ type: "facts", facts: [{ label: "x", value: text }] }, { type: "list", items: `{{#each ${text.slice(2, -2)}}}{{this.a}}{{/each}}` }] });
  const actions: DraftAction[] = [
    { name: "a", type: "getForecast", values: { place: "{{a.x}}" } },
    { name: "ab", type: "getForecast", values: { place: "{{a.x}} {{ab.x}} a.x", units: "celsius", empty: undefined } },
    { name: "message", type: "postMessage", values: { text: "{{a.y}}", card: card("{{a.x}}") } },
  ];

  it("rewrites what later steps call its result, inside the card too", () => {
    expect(renameStep(actions, 0, "b")).toEqual([
      { name: "b", type: "getForecast", values: { place: "{{a.x}}" } },
      { name: "ab", type: "getForecast", values: { place: "{{b.x}} {{ab.x}} a.x", units: "celsius", empty: undefined } },
      { name: "message", type: "postMessage", values: { text: "{{b.y}}", card: card("{{b.x}}") } },
    ]);
  });

  it.each(["ab", "", "B", "trigger", "a"])("changes nothing for %j", (name) => {
    expect(renameStep(actions, 0, name)).toBe(actions);
  });
});
