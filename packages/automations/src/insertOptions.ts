import { eachPathsAt, itemFieldsAt, type AvailableResults, type ResultField } from "@maple/schema";

/** One choice of the "Insert a result" menu. `before` goes in front of the cursor, `after` behind it. */
export type InsertOption = { label: string; before: string; after: string };
/** The choices from one step, or from an item of the list the cursor is in. */
export type InsertGroup = { label: string; options: InsertOption[] };

function optionFor(name: string, { path, label, kind }: ResultField, lineBreak: string): InsertOption {
  const full = [name, ...path].join(".");
  if (kind === "value") return { label, before: `{{${full}}}`, after: "" };
  return { label: `${label}: repeat for each…`, before: `{{#each ${full}}}`, after: `${lineBreak}{{/each}}` };
}

/**
 * What can be inserted at a place in a setting's text: the item's fields when it is inside an `{{#each}}`, then each
 * step's results. With `linePerItem`, for a text that is split into items at its line breaks, a list ends each of its
 * items with one; a list inside an item doesn't, because it would split that item.
 */
export function insertGroups({
  results,
  text,
  at,
  linePerItem = false,
}: {
  results: AvailableResults;
  text: string;
  at: number;
  linePerItem?: boolean;
}): InsertGroup[] {
  const lineBreak = linePerItem && eachPathsAt(text, at).length === 0 ? "\n" : "";
  const groups: InsertGroup[] = [];
  const item = itemFieldsAt(text, at, results);
  if (item) {
    const itself = { label: "The item itself", before: "{{this}}", after: "" };
    groups.push({ label: "Each item", options: item.length === 0 ? [itself] : item.map((field) => optionFor("this", field, lineBreak)) });
  }
  for (const { name, label, fields } of results) {
    if (fields.length === 0) continue;
    const isShared = results.some((other) => other.label === label && other.name !== name);
    groups.push({ label: isShared ? `${label} (${name})` : label, options: fields.map((field) => optionFor(name, field, lineBreak)) });
  }
  return groups;
}

/** The text with a choice in place of what was selected, and where the cursor goes. */
export function insertResult(text: string, { start, end }: { start: number; end: number }, { before, after }: InsertOption): { text: string; cursor: number } {
  return { text: text.slice(0, start) + before + after + text.slice(end), cursor: start + before.length };
}
