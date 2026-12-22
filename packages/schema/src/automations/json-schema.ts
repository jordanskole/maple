import { z } from "zod";
import { ResultValueSchema, type ResultValue } from "./result-value.js";

/**
 * What a setting's `.meta({ format })` may say, beyond JSON Schema's own formats. The settings form picks an input by
 * it, and `fillParams` how a placeholder's value goes in. `markdownList` is Markdown with one item per line.
 * `room` and `mailbox` hold the id of a chat room and of one of the saver's own mailboxes.
 */
export const SETTING_FORMATS = { markdown: "markdown", markdownList: "markdownList", room: "room", card: "card", mailbox: "mailbox" } as const;
export type SettingFormat = (typeof SETTING_FORMATS)[keyof typeof SETTING_FORMATS];

/** The parts of a JSON Schema that Maple reads. `input` is our own, from `.meta()`, and so are the formats in `SETTING_FORMATS`. */
export type JsonSchemaNode = {
  type?: string | string[];
  title?: string;
  description?: string;
  default?: ResultValue;
  const?: ResultValue;
  enum?: string[];
  format?: string;
  input?: string;
  properties?: Record<string, JsonSchemaNode>;
  required?: string[];
  items?: JsonSchemaNode;
  anyOf?: JsonSchemaNode[];
  oneOf?: JsonSchemaNode[];
  $ref?: string;
  $defs?: Record<string, JsonSchemaNode>;
};

/** A schema as JSON Schema: what goes into it, or what comes out. Throws when it can't be written as one. */
export function jsonSchemaOf(schema: z.ZodType, io: "input" | "output"): JsonSchemaNode {
  return z.toJSONSchema(schema, { io }) as JsonSchemaNode;
}

/**
 * The names of the top-level fields whose `.meta({ format })` is `format`. Throws when JSON Schema can't describe the
 * schema, or when the format is anywhere else in it (under `anyOf` for a nullable field, inside a union of params, a
 * list or a nested object): an answer that left such a field out would let a check built on it (who owns a mailbox)
 * pass for a field it never saw. It reads the input side, which is what the settings form shows and what is saved:
 * a format given only on the output side of a pipe or codec isn't seen, so put a setting's format on what it accepts.
 */
export function fieldsWithFormat(params: z.ZodType, format: SettingFormat): string[] {
  let schema: JsonSchemaNode;
  let everywhere: number;
  try {
    schema = jsonSchemaOf(params, "input");
    everywhere = countFormat(ResultValueSchema.parse(schema), format);
  } catch (error: unknown) {
    throw new Error("The settings of this schema can't be read as JSON Schema", { cause: error });
  }
  const names = Object.entries(schema.properties ?? {}).flatMap(([name, property]) => (property.format === format ? [name] : []));
  if (names.length !== everywhere) throw new Error("A setting with this format is nested where it can't be read");
  return names;
}

/** How many objects anywhere in a JSON value have `format` as their `format`. */
function countFormat(value: ResultValue, format: SettingFormat): number {
  if (Array.isArray(value)) return value.reduce((sum: number, item) => sum + countFormat(item, format), 0);
  if (value === null || typeof value !== "object") return 0;
  const own = value.format === format ? 1 : 0;
  return Object.values(value).reduce((sum: number, item) => sum + countFormat(item, format), own);
}

export function hasType(node: JsonSchemaNode, type: string): boolean {
  return Array.isArray(node.type) ? node.type.includes(type) : node.type === type;
}
