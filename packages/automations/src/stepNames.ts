import { MAX_STEP_NAME_LENGTH, RESERVED_NAMES, renameInTemplate, STEP_NAME_PATTERN } from "@maple/schema";
import type { DraftAction } from "./draft.js";
import type { SettingValue, SettingsValues } from "./settingsFields.js";

/** The rule for a step's name, for people. */
export const STEP_NAME_RULE = "Start with a lowercase letter, then use only letters and numbers";

/** `forecast` for `getForecast`, or `forecast2` when that is taken. */
export function defaultStepName(type: string, taken: readonly string[]): string {
  const base = type.replace(/^(?:get|post)([A-Z])/, (_, first: string) => first.toLowerCase());
  const isFree = (name: string) => !taken.includes(name) && !RESERVED_NAMES.includes(name);
  let name = base;
  for (let n = 2; !isFree(name); n++) name = `${base}${n}`;
  return name;
}

/** Why a step can't have this name, beside the other steps' names; null when it can. */
export function stepNameProblem(name: string, others: readonly string[]): string | null {
  if (!STEP_NAME_PATTERN.test(name)) return STEP_NAME_RULE;
  if (name.length > MAX_STEP_NAME_LENGTH) return `Use at most ${MAX_STEP_NAME_LENGTH} characters`;
  if (RESERVED_NAMES.includes(name)) return `A step can't be called "${name}"`;
  return others.includes(name) ? `Another step is called "${name}"` : null;
}

function renameInValue(value: SettingValue, from: string, to: string): SettingValue {
  if (typeof value === "string") return renameInTemplate(value, from, to);
  if (Array.isArray(value)) return value.map((item) => renameInValue(item, from, to));
  if (typeof value === "object" && value !== null) {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, renameInValue(item, from, to)]));
  }
  return value;
}

function renameInValues(values: SettingsValues, from: string, to: string): SettingsValues {
  return Object.fromEntries(Object.entries(values).map(([name, value]) => [name, value === undefined ? undefined : renameInValue(value, from, to)]));
}

/** Renames a step, and its name in the placeholders of the steps after it. The same actions when it can't have the name, or has it already. */
export function renameStep(actions: DraftAction[], index: number, name: string): DraftAction[] {
  const step = actions[index];
  const others = actions.flatMap((each, i) => (i === index ? [] : [each.name]));
  if (!step || step.name === name || stepNameProblem(name, others) !== null) return actions;
  return actions.map((each, i) => {
    if (i < index) return each;
    return i === index ? { ...each, name } : { ...each, values: renameInValues(each.values, step.name, name) };
  });
}
