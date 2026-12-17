import { z } from "zod";

/** A setting's value, as JSON can hold it. */
export type SettingValue = string | number | boolean | null | SettingValue[] | { [key: string]: SettingValue };
/** A form's values by setting name; an empty input is undefined. */
export type SettingsValues = Record<string, SettingValue | undefined>;

/** One input of a settings form. */
export type SettingsField = {
  name: string;
  title: string;
  description?: string;
  required: boolean;
  default?: SettingValue;
  input: "text" | "number" | "duration" | "select" | "multiSelect" | "time" | "timeZone";
  options?: string[];
};

/** The parts of JSON Schema that settings use. `input` is our own, from `.meta()`. */
type Property = {
  type?: string;
  title?: string;
  description?: string;
  default?: SettingValue;
  enum?: string[];
  items?: Property;
  input?: string;
};

function inputFor(name: string, property: Property): Pick<SettingsField, "input" | "options"> {
  if (property.input === "time" || property.input === "timeZone") return { input: property.input };
  if (property.input === "duration" && isNumber(property)) return { input: "duration" };
  if (property.type === "string") return property.enum ? { input: "select", options: property.enum } : { input: "text" };
  if (isNumber(property)) return { input: "number" };
  if (property.type === "array" && property.items?.enum) return { input: "multiSelect", options: property.items.enum };
  throw new Error(`The settings form can't show "${name}"`);
}

function propertiesOf(schema: z.ZodType) {
  return z.toJSONSchema(schema, { io: "input" }) as { properties?: Record<string, Property>; required?: string[] };
}

const isNumber = (property: Property) => property.type === "number" || property.type === "integer";

/** The fields that hold a time in milliseconds. Unlike `settingsFields`, never throws, so text can use it: none when JSON Schema can't describe the schema. */
export function durationFields(schema: z.ZodType): string[] {
  let properties: Record<string, Property>;
  try {
    properties = propertiesOf(schema).properties ?? {};
  } catch {
    return [];
  }
  return Object.entries(properties)
    .filter(([, property]) => property.input === "duration" && isNumber(property))
    .map(([name]) => name);
}

/** The form for a trigger's settings or an action's params. Throws on a type the form can't show. */
export function settingsFields(schema: z.ZodType): SettingsField[] {
  const { properties = {}, required = [] } = propertiesOf(schema);
  return Object.entries(properties).map(([name, property]) => ({
    name,
    title: property.title ?? name,
    ...(property.description ? { description: property.description } : {}),
    required: required.includes(name),
    ...(property.default === undefined ? {} : { default: property.default }),
    ...inputFor(name, property),
  }));
}

/** What a form starts with: defaults, the browser's time zone, and empty text. */
export function startingValues(schema: z.ZodType): SettingsValues {
  const values: SettingsValues = {};
  for (const field of settingsFields(schema)) {
    if (field.default !== undefined) values[field.name] = field.default;
    else if (field.input === "timeZone") values[field.name] = Intl.DateTimeFormat().resolvedOptions().timeZone;
    else if (field.required && (field.input === "text" || field.input === "time")) values[field.name] = "";
  }
  return values;
}

/** What is wrong with each setting, by its name. */
export function settingsProblems(schema: z.ZodType, values: SettingsValues): Record<string, string> {
  const problems: Record<string, string> = {};
  for (const { path, message } of schema.safeParse(values).error?.issues ?? []) {
    const name = String(path[0] ?? "");
    problems[name] ??= values[name] === undefined ? "Enter a value" : message;
  }
  return problems;
}
