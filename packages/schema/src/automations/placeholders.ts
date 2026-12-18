import type { z } from "zod";
import { escapeMarkdown } from "../chat/markdown.js";
import { hasType, jsonSchemaOf, SETTING_FORMATS, type JsonSchemaNode } from "./json-schema.js";
import type { ResultObject, ResultValue } from "./result-value.js";

/** The text of a step's setting, split into plain text, values to insert and blocks to repeat. */
export type PlaceholderNode =
  | { kind: "text"; text: string }
  | { kind: "value"; path: string[] }
  | { kind: "each"; path: string[]; body: PlaceholderNode[] };

/** What placeholders can read: `trigger` and each earlier step's name. */
export type PlaceholderScope = Record<string, ResultValue>;

export class PlaceholderSyntaxError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PlaceholderSyntaxError";
  }
}

export class PlaceholderError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PlaceholderError";
  }
}

const SEGMENT = /^[A-Za-z0-9_-]+$/;
const EACH = "#each";

/** Whether a path can name a field with this key: not one with a dot or a space in it. */
export const canBeNamed = (key: string) => SEGMENT.test(key);

function parsePath(raw: string): string[] {
  const segments = raw.split(".");
  if (!segments.every((segment) => SEGMENT.test(segment))) throw new PlaceholderSyntaxError(`"${raw}" is not a path`);
  return segments;
}

/** Splits text on `{{path}}`, `{{#each path}}` and `{{/each}}`. Throws `PlaceholderSyntaxError` when they do not make sense. */
export function parseTemplate(text: string): PlaceholderNode[] {
  const root: PlaceholderNode[] = [];
  // Each open block, innermost last, with the path it was opened with for the error message.
  const open: { body: PlaceholderNode[]; label: string }[] = [];
  let current = root;
  let at = 0;
  while (at < text.length) {
    const start = text.indexOf("{{", at);
    if (start === -1) break;
    if (start > at) current.push({ kind: "text", text: text.slice(at, start) });
    const end = text.indexOf("}}", start + 2);
    if (end === -1) throw new PlaceholderSyntaxError("Unclosed {{");
    const inner = text.slice(start + 2, end).trim();
    at = end + 2;
    if (inner === "") throw new PlaceholderSyntaxError("Empty placeholder {{}}");
    if (inner === "/each") {
      const block = open.pop();
      if (!block) throw new PlaceholderSyntaxError("{{/each}} without {{#each}}");
      current = open[open.length - 1]?.body ?? root;
    } else if (inner === EACH || inner.startsWith(`${EACH} `)) {
      const raw = inner.slice(EACH.length).trim();
      if (raw === "") throw new PlaceholderSyntaxError("{{#each}} needs a path");
      const body: PlaceholderNode[] = [];
      current.push({ kind: "each", path: parsePath(raw), body });
      open.push({ body, label: raw });
      current = body;
    } else {
      current.push({ kind: "value", path: parsePath(inner) });
    }
  }
  if (at < text.length) current.push({ kind: "text", text: text.slice(at) });
  const unclosed = open[open.length - 1];
  if (unclosed) throw new PlaceholderSyntaxError(`Unclosed {{#each ${unclosed.label}}}`);
  return root;
}

/** Every whole `{{…}}`, split as `parseTemplate` splits them, but without refusing text that is still being written. */
const WHOLE = /\{\{([\s\S]*?)\}\}/g;

/** The paths of the `{{#each}}` blocks that are open at a place in the text, innermost last. Never throws: one whose path makes no sense has an empty path. */
export function eachPathsAt(text: string, at: number): string[][] {
  const open: string[][] = [];
  for (const { 0: whole, 1: raw = "", index } of text.matchAll(WHOLE)) {
    if (index + whole.length > at) break;
    const inner = raw.trim();
    if (inner === "/each") open.pop();
    else if (inner === EACH || inner.startsWith(`${EACH} `)) {
      const path = inner.slice(EACH.length).trim().split(".");
      open.push(path.every((segment) => SEGMENT.test(segment)) ? path : []);
    }
  }
  return open;
}

/** The text with its placeholders for the result `from` reading `to` instead. Anything that is not such a placeholder stays as it is. */
export function renameInTemplate(text: string, from: string, to: string): string {
  return text.replace(WHOLE, (whole, inner: string) => {
    const [, before = "", path = ""] = /^(\s*(?:#each )?\s*)(\S*)\s*$/.exec(inner) ?? [];
    const segments = path.split(".");
    if (segments[0] !== from || !segments.every((segment) => SEGMENT.test(segment))) return whole;
    const start = 2 + before.length;
    return whole.slice(0, start) + to + whole.slice(start + from.length);
  });
}

type Frame = { item: ResultValue };

function isRecord(value: ResultValue | undefined): value is ResultObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Follows a path through own properties only; anything else has no value. */
function resolve(path: string[], scope: PlaceholderScope, frames: Frame[]): ResultValue | undefined {
  const [head, ...rest] = path;
  let value: ResultValue | undefined;
  if (head === "this") value = frames[frames.length - 1]?.item;
  else if (head !== undefined && Object.hasOwn(scope, head)) value = scope[head];
  for (const key of rest) {
    if (!isRecord(value) || !Object.hasOwn(value, key)) return undefined;
    value = value[key];
  }
  return value;
}

function show(value: ResultValue, placeholder: string, options: { markdown: boolean; listItems: boolean }): string {
  if (value === null) throw new PlaceholderError(`${placeholder} has no value`);
  if (Array.isArray(value)) throw new PlaceholderError(`${placeholder} is a list: use {{#each}}`);
  if (typeof value === "object") throw new PlaceholderError(`${placeholder} is an object`);
  let out = String(value);
  if (options.listItems) out = out.replace(/\r\n|\r|\n/g, " ");
  if (options.markdown) out = escapeMarkdown(out);
  return out;
}

/**
 * Fills the placeholders in a setting's text. With `markdown`, inserted values are escaped (the text's own
 * Markdown is kept); with `listItems`, a newline in a value becomes a space so it stays one list item.
 * Throws `PlaceholderError` naming the placeholder that has no value.
 */
export function fillTemplate(text: string, scope: PlaceholderScope, options: { markdown: boolean; listItems: boolean }): string {
  const render = (nodes: PlaceholderNode[], frames: Frame[]): string => {
    let out = "";
    for (const node of nodes) {
      if (node.kind === "text") out += node.text;
      else if (node.kind === "value") out += show(resolve(node.path, scope, frames) ?? null, `{{${node.path.join(".")}}}`, options);
      else {
        const label = `{{#each ${node.path.join(".")}}}`;
        const list = resolve(node.path, scope, frames);
        if (list === undefined || list === null) throw new PlaceholderError(`${label} has no value`);
        if (!Array.isArray(list)) throw new PlaceholderError(`${label} is not a list`);
        for (const item of list) out += render(node.body, [...frames, { item }]);
      }
    }
    return out;
  };
  return render(parseTemplate(text), []);
}

/** The schema node that describes this value: through a reference, and the right branch of a union. */
function describe(node: JsonSchemaNode, value: ResultValue, defs: Record<string, JsonSchemaNode>): JsonSchemaNode {
  if (node.$ref?.startsWith("#/$defs/")) {
    const target = defs[node.$ref.slice("#/$defs/".length)];
    if (target) return describe(target, value, defs);
  }
  const branches = node.oneOf ?? node.anyOf;
  if (!branches) return node;
  const kind = typeof value === "string" ? "string" : Array.isArray(value) ? "array" : isRecord(value) ? "object" : "other";
  const ofKind = branches.filter((branch) => {
    const resolved = branch.$ref ? describe(branch, value, defs) : branch;
    return hasType(resolved, kind) || (kind === "object" && resolved.properties !== undefined) || resolved.oneOf !== undefined || resolved.anyOf !== undefined;
  });
  if (isRecord(value) && typeof value["type"] === "string") {
    const byType = ofKind.find((branch) => {
      const resolved = branch.$ref ? describe(branch, value, defs) : branch;
      return resolved.properties?.["type"]?.const === value["type"];
    });
    if (byType) return describe(byType, value, defs);
  }
  const first = ofKind[0];
  return first ? describe(first, value, defs) : {};
}

/**
 * Fills every string in a step's params, going into objects and lists. The params' schema decides how: a
 * string whose `.meta({ format })` is `"markdown"` has inserted values escaped, `"markdownList"` escapes them
 * and keeps each value on one line, and anything else is filled as typed.
 */
export function fillParams(params: ResultObject, scope: PlaceholderScope, schema: z.ZodType): ResultObject {
  const root = jsonSchemaOf(schema, "input");
  const defs = root.$defs ?? {};
  const fillObject = (object: ResultObject, { properties }: JsonSchemaNode): ResultObject =>
    Object.fromEntries(Object.entries(object).map(([key, item]) => [key, fill(item, properties?.[key] ?? {})]));
  const fill = (value: ResultValue, node: JsonSchemaNode): ResultValue => {
    const here = describe(node, value, defs);
    if (typeof value === "string") {
      const listItems = here.format === SETTING_FORMATS.markdownList;
      return fillTemplate(value, scope, { markdown: listItems || here.format === SETTING_FORMATS.markdown, listItems });
    }
    if (Array.isArray(value)) return value.map((item) => fill(item, here.items ?? {}));
    return isRecord(value) ? fillObject(value, here) : value;
  };
  return fillObject(params, describe(root, params, defs));
}
