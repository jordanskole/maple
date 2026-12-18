import type { z } from "zod";
import type { AutomationConfig } from "./definition.js";
import { hasType, jsonSchemaOf, type JsonSchemaNode } from "./json-schema.js";
import type { Registries } from "./library.js";
import { canBeNamed, eachPathsAt, parseTemplate, PlaceholderSyntaxError, type PlaceholderNode } from "./placeholders.js";

/** One thing a later step can use: a value, or a list to repeat over with `{{#each}}`. */
export type ResultField = {
  /** Where it is inside the result: `["high"]`, or `["today", "high"]` for a field of a nested object. */
  path: string[];
  /** What people see: the field's `.meta({ title })`, else its key. */
  label: string;
  kind: "value" | "list";
  /** What each item of a list has. A list of objects has their fields; a list of strings has `[]`. */
  items?: ResultField[];
};

/** The trigger and the earlier named steps that a placeholder may use, in order. */
export type AvailableResults = { name: string; label: string; fields: ResultField[] }[];

function isNull(node: JsonSchemaNode): boolean {
  return Array.isArray(node.type) ? node.type.length === 1 && node.type[0] === "null" : node.type === "null";
}

/** The schema a `$ref` points at. Zod writes `#` for the whole schema and `#/$defs/…` for a part of it that repeats. */
function follow(node: JsonSchemaNode, root: JsonSchemaNode): JsonSchemaNode {
  if (node.$ref === "#") return root;
  const target = node.$ref?.startsWith("#/$defs/") ? root.$defs?.[node.$ref.slice("#/$defs/".length)] : undefined;
  return target ? follow(target, root) : node;
}

/** The schema that says what the field holds. A nullable or optional field is the field it wraps. */
function unwrap(node: JsonSchemaNode, root: JsonSchemaNode): JsonSchemaNode[] {
  const here = follow(node, root);
  const branches = here.anyOf ?? here.oneOf;
  if (!branches) return [here];
  return branches.map((branch) => follow(branch, root)).filter((branch) => !isNull(branch));
}

const isPlain = (node: JsonSchemaNode) => !node.properties && !hasType(node, "array") && !hasType(node, "object");

/** `around` is the objects this one is inside: a schema that repeats inside itself stops there. */
function fieldsOf(object: JsonSchemaNode, prefix: string[], root: JsonSchemaNode, around: readonly JsonSchemaNode[] = []): ResultField[] {
  const inside = [...around, object];
  const out: ResultField[] = [];
  for (const [key, property] of Object.entries(object.properties ?? {})) {
    if (!canBeNamed(key)) continue;
    const path = [...prefix, key];
    const branches = unwrap(property, root);
    const only = branches.length === 1 ? branches[0] : undefined;
    const label = property.title ?? only?.title ?? key;
    if (only && hasType(only, "array")) {
      const item = only.items ? unwrap(only.items, root) : [];
      const each = item.length === 1 && item[0]?.properties ? item[0] : undefined;
      if (each && !inside.includes(each)) out.push({ path, label, kind: "list", items: fieldsOf(each, [], root, inside) });
      else if (item.every(isPlain)) out.push({ path, label, kind: "list", items: [] });
    } else if (only?.properties) {
      if (!inside.includes(only)) out.push(...fieldsOf(only, path, root, inside));
    } else if (branches.every(isPlain)) {
      out.push({ path, label, kind: "value" });
    }
  }
  return out;
}

/**
 * What a step's result (or an event's data) offers to placeholders. Nested objects are flattened to dotted
 * paths, and a list of objects carries its items' fields. Left out, because a placeholder couldn't show them: a list
 * of lists or of more than one kind of object, a schema that repeats inside itself, and a key a path can't name. A
 * schema that is not an object, or that cannot be written as JSON Schema, offers nothing. Never throws.
 */
export function resultFields(schema: z.ZodType): ResultField[] {
  let root: JsonSchemaNode;
  try {
    root = jsonSchemaOf(schema, "output");
  } catch {
    return [];
  }
  const object = unwrap(root, root)[0];
  return object ? fieldsOf(object, [], root) : [];
}

/**
 * What a step at `order` may use in its placeholders: the trigger (its event's `data`, and `time`, the
 * event's time, which wins over a data field called `time`), then every step with a lower `order` that has a
 * name and an action with an `output`, in order. A name the config uses twice is listed twice.
 */
export function availableResults(config: AutomationConfig, registries: Registries, order: number): AvailableResults {
  const results: AvailableResults = [];
  const event = registries.events.get(config.trigger.eventType);
  if (event) {
    const fields = resultFields(event.data).filter((field) => field.path[0] !== "time");
    results.push({ name: "trigger", label: event.label, fields: [...fields, { path: ["time"], label: "Time", kind: "value" }] });
  }
  const earlier = config.actions.filter((entry) => entry.order < order).sort((a, b) => a.order - b.order);
  for (const entry of earlier) {
    const def = registries.actions.get(entry.action.type);
    if (entry.name === undefined || !def?.output) continue;
    results.push({ name: entry.name, label: def.label, fields: resultFields(def.output) });
  }
  return results;
}

/** What `this` is inside an `{{#each}}`: an object with these fields, or (with none) a plain value. */
type ItemScope = { fields: ResultField[] };

type Found = { kind: "field"; field: ResultField } | { kind: "item"; item: ItemScope };

function resolvePath(path: string[], results: AvailableResults, items: ItemScope[]): Found | undefined {
  const [head, ...rest] = path;
  const key = rest.join(".");
  if (head === "this") {
    const item = items[items.length - 1];
    if (!item) return undefined;
    if (rest.length === 0) return { kind: "item", item };
    const field = item.fields.find((candidate) => candidate.path.join(".") === key);
    return field && { kind: "field", field };
  }
  const field = results.find((result) => result.name === head)?.fields.find((candidate) => candidate.path.join(".") === key);
  return rest.length > 0 && field ? { kind: "field", field } : undefined;
}

/**
 * What an item has, at a place in the text inside `{{#each}}`: its fields for `{{this.field}}`, or none when the item
 * is a plain value (`{{this}}`). Undefined outside every block, and in one whose list isn't a result. Never throws.
 */
export function itemFieldsAt(text: string, at: number, results: AvailableResults): ResultField[] | undefined {
  let item: ItemScope | undefined;
  for (const path of eachPathsAt(text, at)) {
    const found = resolvePath(path, results, item ? [item] : []);
    item = found?.kind === "field" && found.field.kind === "list" ? { fields: found.field.items ?? [] } : undefined;
  }
  return item?.fields;
}

/**
 * What is wrong with the placeholders in one string, as messages (none if it is fine): bad syntax, a path
 * that is not a result of the trigger or an earlier step, a list used as a value, or `#each` over a value.
 * Inside `#each`, `this` is an item of the list. Never throws.
 */
export function placeholderIssues(text: string, results: AvailableResults): string[] {
  let nodes: PlaceholderNode[];
  try {
    nodes = parseTemplate(text);
  } catch (error) {
    if (error instanceof PlaceholderSyntaxError) return [error.message];
    throw error;
  }
  const issues: string[] = [];
  const walk = (list: PlaceholderNode[], items: ItemScope[]): void => {
    for (const node of list) {
      if (node.kind === "text") continue;
      const path = node.path.join(".");
      const found = resolvePath(node.path, results, items);
      if (node.kind === "value") {
        if (!found) issues.push(`{{${path}}} isn't a result of an earlier step`);
        else if (found.kind === "field" && found.field.kind === "list") issues.push(`{{${path}}} is a list: use {{#each}}`);
        else if (found.kind === "item" && found.item.fields.length > 0) issues.push(`{{${path}}} is an object: use {{this.field}}`);
      } else if (!found) {
        issues.push(`{{#each ${path}}} isn't a result of an earlier step`);
      } else if (found.kind === "item" || found.field.kind !== "list") {
        issues.push(`{{#each ${path}}} needs a list`);
      } else {
        walk(node.body, [...items, { fields: found.field.items ?? [] }]);
      }
    }
  };
  walk(nodes, []);
  return issues;
}
