import { z } from "zod";
import type { ResultValue } from "./result-value.js";

/**
 * What a setting's `.meta({ format })` may say, beyond JSON Schema's own formats. The settings form picks an input by
 * it, and `fillParams` how a placeholder's value goes in. `markdownList` is Markdown with one item per line.
 */
export const SETTING_FORMATS = { markdown: "markdown", markdownList: "markdownList", room: "room", card: "card" } as const;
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

export function hasType(node: JsonSchemaNode, type: string): boolean {
  return Array.isArray(node.type) ? node.type.includes(type) : node.type === type;
}
