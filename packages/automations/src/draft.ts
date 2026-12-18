import { registries } from "@maple/library";
import { placeholderIssues, stringLeaves, type AvailableResults } from "@maple/schema";
import type { z } from "zod";
import { blockTitle, cardOf } from "./card.js";
import { settingsFields, settingsProblems, type SettingsProblem, type SettingsValues } from "./settingsFields.js";

/** One step on the canvas: the trigger, or an action. */
export type DraftStep = { type: string; values: SettingsValues };
/** An action on the canvas. Later steps use its result by its name. */
export type DraftAction = DraftStep & { name: string };
/** Which card: the trigger, or the action at this place. */
export type CardId = "trigger" | number;

/** What a person fills in for this trigger or action; undefined when there is nothing to fill in. */
export function schemaFor(card: CardId, type: string): z.ZodType | undefined {
  return card === "trigger" ? registries.events.get(type)?.settings : registries.actions.get(type)?.params;
}

/** What is wrong with a step: its settings, then its placeholders. Without `results` the placeholders are not checked. */
export function stepProblems(card: CardId, { type, values }: DraftStep, results?: AvailableResults): SettingsProblem[] {
  const schema = schemaFor(card, type);
  const problems = schema ? settingsProblems(schema, values) : [];
  if (!results) return problems;
  const texts = Object.entries(values).flatMap(([name, value]) => (value === undefined ? [] : stringLeaves(value, [name])));
  return [...problems, ...texts.flatMap(([path, text]) => placeholderIssues(text, results).map((message) => ({ path, message })))];
}

/** What is wrong at this setting, or this part of a card; undefined when nothing is. */
export function problemAt(problems: readonly SettingsProblem[], path: string): string | undefined {
  return problems.find((problem) => problem.path === path)?.message;
}

/** The problems inside this setting, or this part of a card, with their paths from there. */
export function problemsUnder(problems: readonly SettingsProblem[], path: string): SettingsProblem[] {
  const prefix = `${path}.`;
  return problems.filter((problem) => problem.path.startsWith(prefix)).map(({ path, message }) => ({ path: path.slice(prefix.length), message }));
}

/** `Place: Enter a place`, or `Card, block 2 (List): …` for a problem inside a card. */
export function describeProblem(card: CardId, { type, values }: DraftStep, { path, message }: SettingsProblem): string {
  const schema = schemaFor(card, type);
  const [name = "", , index] = path.split(".");
  const field = schema && settingsFields(schema).find((each) => each.name === name);
  const block = field?.input === "card" && index !== undefined ? cardOf(values[name])?.blocks[Number(index)] : undefined;
  const where = block ? `, block ${blockTitle(block, Number(index))}` : "";
  return `${field?.title ?? name}${where}: ${message}`;
}
