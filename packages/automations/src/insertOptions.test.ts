import type { AvailableResults } from "@maple/schema";
import { describe, expect, it } from "vitest";
import { insertGroups, insertResult } from "./insertOptions.js";

const results: AvailableResults = [
  { name: "trigger", label: "On a schedule", fields: [{ path: ["time"], label: "Time", kind: "value" }] },
  { name: "empty", label: "Wait", fields: [] },
  {
    name: "appointments",
    label: "Get the day's appointments",
    fields: [
      { path: ["count"], label: "How many", kind: "value" },
      {
        path: ["items"],
        label: "Appointments",
        kind: "list",
        items: [
          { path: ["title"], label: "Title", kind: "value" },
          { path: ["people"], label: "People", kind: "list", items: [] },
        ],
      },
    ],
  },
];
const groups = (text: string, options = {}) => insertGroups({ results, text, at: text.length, ...options });
/** The text after choosing, with `|` where the cursor is. */
function choose(text: string, label: string, options: { linePerItem?: boolean } = {}) {
  const option = groups(text, options).flatMap((group) => group.options).find((each) => each.label === label);
  if (!option) throw new Error(`No ${label}`);
  const next = insertResult(text, { start: text.length, end: text.length }, option);
  return `${next.text.slice(0, next.cursor)}|${next.text.slice(next.cursor)}`;
}

describe("insertGroups", () => {
  it("lists each step that has results, by its label", () => {
    expect(groups("").map(({ label, options }) => [label, options.map((option) => option.label)])).toEqual([
      ["On a schedule", ["Time"]],
      ["Get the day's appointments", ["How many", "Appointments: repeat for each…"]],
    ]);
  });

  it("tells two steps with one label apart by their names", () => {
    const twice = ["forecast", "forecast2"].map((name) => ({ name, label: "Get the forecast", fields: results[0]!.fields }));
    expect(insertGroups({ results: [results[0]!, ...twice], text: "", at: 0 }).map((group) => group.label)).toEqual([
      "On a schedule",
      "Get the forecast (forecast)",
      "Get the forecast (forecast2)",
    ]);
  });

  it("adds the item's fields inside a list, first", () => {
    const inside = groups("{{#each appointments.items}}");
    expect(inside[0]).toMatchObject({ label: "Each item", options: [{ label: "Title" }, { label: "People: repeat for each…" }] });
    expect(inside).toHaveLength(3);
    expect(groups("{{#each appointments.items}}{{#each this.people}}")[0]).toMatchObject({ label: "Each item", options: [{ label: "The item itself" }] });
    expect(groups("{{#each appointments.items}}{{/each}}")).toHaveLength(2);
  });
});

describe("insertResult", () => {
  it("inserts a value, with the cursor after it", () => {
    expect(choose("Today: ", "How many")).toBe("Today: {{appointments.count}}|");
    expect(choose("{{#each appointments.items}}", "Title")).toBe("{{#each appointments.items}}{{this.title}}|");
    expect(choose("{{#each appointments.items}}{{#each this.people}}", "The item itself")).toMatch(/\{\{this\}\}\|$/);
  });

  it("wraps for a list, with the cursor inside", () => {
    expect(choose("", "Appointments: repeat for each…")).toBe("{{#each appointments.items}}|{{/each}}");
  });

  it("puts each item of a list block on its own line, but not a list inside an item", () => {
    expect(choose("", "Appointments: repeat for each…", { linePerItem: true })).toBe("{{#each appointments.items}}|\n{{/each}}");
    expect(choose("{{#each appointments.items}}", "People: repeat for each…", { linePerItem: true })).toBe(
      "{{#each appointments.items}}{{#each this.people}}|{{/each}}",
    );
  });

  it("replaces what is selected", () => {
    const [option] = groups("")[0]!.options;
    expect(insertResult("one two three", { start: 4, end: 7 }, option!)).toEqual({ text: "one {{trigger.time}} three", cursor: 20 });
  });
});
