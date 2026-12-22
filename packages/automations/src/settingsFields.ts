import { fieldsWithFormat, hasType, jsonSchemaOf, SETTING_FORMATS, type JsonSchemaNode, type ResultValue, type SettingFormat } from "@maple/schema";
import type { z } from "zod";

/** A setting's value, as JSON can hold it: the same shape as a step's result. */
export type SettingValue = ResultValue;
/** A form's values by setting name; an empty input is undefined. */
export type SettingsValues = Record<string, SettingValue | undefined>;

/** One input of a settings form. */
export type SettingsField = {
  name: string;
  title: string;
  description?: string;
  required: boolean;
  default?: SettingValue;
  /** `markdownList` is Markdown with one item per line. */
  input: SettingFormat | "text" | "number" | "duration" | "select" | "multiSelect" | "time" | "timeZone";
  options?: string[];
};
/** One thing that is wrong. `path` is the setting's name, then where inside it: `card.blocks.0.text`. */
export type SettingsProblem = { path: string; message: string };

/** The formats of a text; a card is an object. */
const TEXT_FORMATS = [SETTING_FORMATS.room, SETTING_FORMATS.mailbox, SETTING_FORMATS.markdown, SETTING_FORMATS.markdownList] as const;

function inputFor(name: string, property: JsonSchemaNode): Pick<SettingsField, "input" | "options"> {
  if (property.input === "time" || property.input === "timeZone") return { input: property.input };
  if (property.input === "duration" && isNumber(property)) return { input: "duration" };
  if (hasType(property, "object") && property.format === SETTING_FORMATS.card) return { input: "card" };
  const format = hasType(property, "string") && TEXT_FORMATS.find((each) => each === property.format);
  if (format) return { input: format };
  if (hasType(property, "string")) return property.enum ? { input: "select", options: property.enum } : { input: "text" };
  if (isNumber(property)) return { input: "number" };
  if (hasType(property, "array") && property.items?.enum) return { input: "multiSelect", options: property.items.enum };
  throw new Error(`The settings form can't show "${name}"`);
}

const isNumber = (property: JsonSchemaNode) => hasType(property, "number") || hasType(property, "integer");

/** The names of the fields that pass. Unlike `settingsFields`, never throws, so text can use it: none when JSON Schema can't describe the schema. */
function namesWhere(schema: z.ZodType, passes: (property: JsonSchemaNode) => boolean): string[] {
  let properties: Record<string, JsonSchemaNode>;
  try {
    properties = jsonSchemaOf(schema, "input").properties ?? {};
  } catch {
    return [];
  }
  return Object.entries(properties)
    .filter(([, property]) => passes(property))
    .map(([name]) => name);
}

/** The fields in the order the form shows them. Never throws. */
export const fieldNames = (schema: z.ZodType) => namesWhere(schema, () => true);
/** The fields that hold a time in milliseconds. Never throws. */
export const durationFields = (schema: z.ZodType) => namesWhere(schema, (property) => property.input === "duration" && isNumber(property));
/** The fields that hold a chat room's id. Never throws. */
export const roomFields = (schema: z.ZodType) => namesWhere(schema, (property) => property.format === SETTING_FORMATS.room);
/**
 * The fields that hold the id of one of the saver's mailboxes. Unlike the others, it throws (`fieldsWithFormat`) when
 * JSON Schema can't describe the schema or a mailbox is nested inside a field, because the API's ownership check relies
 * on the same answer. A test checks it never throws for any trigger or action Maple ships, so `describeParams` and
 * `settingsProblems`, which read only registered schemas, can call it freely.
 */
export const mailboxFields = (schema: z.ZodType) => fieldsWithFormat(schema, SETTING_FORMATS.mailbox);
/** The fields that hold a card. Never throws. */
export const cardFields = (schema: z.ZodType) => namesWhere(schema, (property) => property.format === SETTING_FORMATS.card);

/** The form for a trigger's settings or an action's params. Throws on a type the form can't show. */
export function settingsFields(schema: z.ZodType): SettingsField[] {
  const { properties = {}, required = [] } = jsonSchemaOf(schema, "input");
  return Object.entries(properties).map(([name, property]) => ({
    name,
    title: property.title ?? name,
    ...(property.description ? { description: property.description } : {}),
    required: required.includes(name),
    ...(property.default === undefined ? {} : { default: property.default }),
    ...inputFor(name, property),
  }));
}

/** The inputs that hold text, so a required one starts empty rather than missing. */
const TEXT_INPUTS: readonly SettingsField["input"][] = ["text", "markdown", "markdownList", "time"];

/** What a form starts with: defaults, the browser's time zone, and empty text. */
export function startingValues(schema: z.ZodType): SettingsValues {
  const values: SettingsValues = {};
  for (const field of settingsFields(schema)) {
    if (field.default !== undefined) values[field.name] = field.default;
    else if (field.input === "timeZone") values[field.name] = Intl.DateTimeFormat().resolvedOptions().timeZone;
    else if (field.required && TEXT_INPUTS.includes(field.input)) values[field.name] = "";
  }
  return values;
}

/** Zod's own words for a text that is too long are for developers. A message the schema gives itself wins over this one. */
function inWords(issue: z.core.$ZodRawIssue): string | undefined {
  if (issue.code !== "too_big") return undefined;
  const most = issue.maximum.toLocaleString("en-US");
  if (issue.origin === "string") return `Use at most ${most} characters`;
  return issue.origin === "array" ? `Have at most ${most}` : undefined;
}

/** What is wrong with the settings, in order. */
export function settingsProblems(schema: z.ZodType, values: SettingsValues): SettingsProblem[] {
  const rooms = roomFields(schema);
  const mailboxes = mailboxFields(schema);
  const missing = (name: string) => (rooms.includes(name) ? "Choose a room" : mailboxes.includes(name) ? "Choose a mailbox" : "Enter a value");
  return (schema.safeParse(values, { error: inWords }).error?.issues ?? []).map(({ path, message }) => {
    const name = String(path[0] ?? "");
    if (values[name] === undefined) return { path: name, message: missing(name) };
    return { path: path.map(String).join("."), message };
  });
}
