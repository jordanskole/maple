import { describe, expect, it } from "vitest";
import { z } from "zod";
import { eachPathsAt, fillParams, fillTemplate, parseTemplate, PlaceholderError, PlaceholderSyntaxError, renameInTemplate, type PlaceholderScope } from "./placeholders.js";

const scope: PlaceholderScope = {
  trigger: { time: "2026-12-18T12:00:00Z" },
  forecast: { summary: "Sunny", high: 41, nothing: null },
  appointments: {
    count: 2,
    items: [
      { title: "*Dentist*", time: "9:00 AM" },
      { title: "Swim\nlesson", time: "4:00 PM" },
    ],
  },
  tags: { list: ["a", "b"] },
  empty: { items: [] },
  groups: { items: [{ people: ["Ann", "Bo"] }, { people: ["Cy"] }] },
};
const plain = { markdown: false, listItems: false };

describe("parseTemplate", () => {
  it("splits text, values and each blocks", () => {
    expect(parseTemplate("a {{x.y}} {{#each l.m}}[{{this}}]{{/each}}")).toEqual([
      { kind: "text", text: "a " },
      { kind: "value", path: ["x", "y"] },
      { kind: "text", text: " " },
      { kind: "each", path: ["l", "m"], body: [{ kind: "text", text: "[" }, { kind: "value", path: ["this"] }, { kind: "text", text: "]" }] },
    ]);
  });

  it("names each problem", () => {
    expect(() => parseTemplate("{{#each forecast.items}}x")).toThrow(new PlaceholderSyntaxError("Unclosed {{#each forecast.items}}"));
    expect(() => parseTemplate("x{{/each}}")).toThrow("{{/each}} without {{#each}}");
    expect(() => parseTemplate("{{}}")).toThrow("Empty placeholder {{}}");
    expect(() => parseTemplate("{{forecast..x}}")).toThrow('"forecast..x" is not a path');
    expect(() => parseTemplate("{{a[0]}}")).toThrow('"a[0]" is not a path');
    expect(() => parseTemplate("{{#if a}}")).toThrow('"#if a" is not a path');
    expect(() => parseTemplate("{{a")).toThrow("Unclosed {{");
  });
});

describe("fillTemplate", () => {
  it("fills a value", () => expect(fillTemplate("Good morning! {{forecast.summary}}, high {{forecast.high}}", scope, plain)).toBe("Good morning! Sunny, high 41"));
  it("repeats an each block", () =>
    expect(fillTemplate("{{#each appointments.items}}{{this.time}} {{this.title}};{{/each}}", scope, plain)).toBe("9:00 AM *Dentist*;4:00 PM Swim\nlesson;"));
  it("uses this for a list of strings", () => expect(fillTemplate("{{#each tags.list}}[{{this}}]{{/each}}", scope, plain)).toBe("[a][b]"));
  it("renders nothing for an empty list", () => expect(fillTemplate("a{{#each empty.items}}x{{/each}}b", scope, plain)).toBe("ab"));
  it("nests each blocks", () =>
    expect(fillTemplate("{{#each groups.items}}{{#each this.people}}{{this}},{{/each}};{{/each}}", scope, plain)).toBe("Ann,Bo,;Cy,;"));
  it("reads a value outside the block from inside it", () =>
    expect(fillTemplate("{{#each tags.list}}{{forecast.summary}}{{this}}{{/each}}", scope, plain)).toBe("Sunnya" + "Sunnyb"));
  it("escapes values in a Markdown param", () =>
    expect(fillTemplate("{{#each appointments.items}}{{this.title}}{{/each}}", scope, { markdown: true, listItems: false })).toContain("\\*Dentist\\*"));
  it("does not escape the template's own text", () =>
    expect(fillTemplate("**Today**: {{forecast.summary}} {{trigger.time}}", scope, { markdown: true, listItems: false })).toBe("**Today**: Sunny 2026\\-12\\-18T12:00:00Z"));
  it("a newline in a value inside a list template becomes a space", () =>
    expect(fillTemplate("{{#each appointments.items}}{{this.title}}\n{{/each}}", scope, { markdown: false, listItems: true })).toBe("*Dentist*\nSwim lesson\n"));
  it("throws on a missing value", () => expect(() => fillTemplate("{{forecast.summry}}", scope, plain)).toThrow(new PlaceholderError("{{forecast.summry}} has no value")));
  it("throws on null, an object, or a list outside each", () => {
    expect(() => fillTemplate("{{forecast.nothing}}", scope, plain)).toThrow("{{forecast.nothing}} has no value");
    expect(() => fillTemplate("{{forecast}}", scope, plain)).toThrow("{{forecast}} is an object");
    expect(() => fillTemplate("{{appointments.items}}", scope, plain)).toThrow("{{appointments.items}} is a list: use {{#each}}");
  });
  it("throws when each is not given a list", () => {
    expect(() => fillTemplate("{{#each forecast.summary}}x{{/each}}", scope, plain)).toThrow("{{#each forecast.summary}} is not a list");
    expect(() => fillTemplate("{{#each nope.items}}x{{/each}}", scope, plain)).toThrow("{{#each nope.items}} has no value");
  });
  it("reads own properties only", () => {
    expect(() => fillTemplate("{{trigger.constructor}}", scope, plain)).toThrow("{{trigger.constructor}} has no value");
    expect(() => fillTemplate("{{trigger.__proto__}}", scope, plain)).toThrow("has no value");
    expect(() => fillTemplate("{{constructor}}", scope, plain)).toThrow("{{constructor}} has no value");
    expect(() => fillTemplate("{{#each tags.list}}{{this.length}}{{/each}}", scope, plain)).toThrow("has no value");
  });
  it("throws a syntax error on an unclosed each", () => expect(() => fillTemplate("{{#each tags.list}}x", scope, plain)).toThrow(PlaceholderSyntaxError));
  it("leaves text without placeholders untouched", () => {
    const text = "a { b } c }} d {x} {";
    expect(fillTemplate(text, scope, plain)).toBe(text);
  });
  it("prints booleans and numbers", () => expect(fillTemplate("{{a.b}} {{a.n}}", { a: { b: true, n: 0.5 } }, plain)).toBe("true 0.5"));
});

describe("fillParams", () => {
  const Block = z.discriminatedUnion("type", [
    z.object({ type: z.literal("heading"), text: z.string() }),
    z.object({ type: z.literal("text"), text: z.string().meta({ format: "markdown" }) }),
    z.object({ type: z.literal("list"), text: z.string().meta({ format: "markdownList" }), size: z.number() }),
  ]);
  const Params = z.object({ title: z.string(), note: z.string().meta({ format: "markdown" }), count: z.number(), blocks: z.array(Block) });

  it("fills nested blocks and keeps non-strings", () => {
    const params = { title: "{{forecast.summary}}", note: "{{forecast.high}}", count: 3, blocks: [{ type: "heading" as const, text: "{{forecast.summary}}" }] };
    expect(fillParams(params, scope, Params)).toEqual({ title: "Sunny", note: "41", count: 3, blocks: [{ type: "heading", text: "Sunny" }] });
  });

  it("picks the union branch by type: a heading's text is raw, a text block's is escaped", () => {
    const params = {
      title: "t",
      note: "n",
      count: 1,
      blocks: [
        { type: "heading" as const, text: "{{trigger.time}}" },
        { type: "text" as const, text: "{{trigger.time}}" },
      ],
    };
    const out = fillParams(params, scope, Params);
    expect(out.blocks).toEqual([
      { type: "heading", text: "2026-12-18T12:00:00Z" },
      { type: "text", text: "2026\\-12\\-18T12:00:00Z" },
    ]);
  });

  it("treats markdownList as escaped, with newlines in values as spaces", () => {
    const params = { title: "t", note: "n", count: 1, blocks: [{ type: "list" as const, text: "{{#each appointments.items}}{{this.title}}\n{{/each}}", size: 2 }] };
    expect(fillParams(params, scope, Params).blocks).toEqual([{ type: "list", text: "\\*Dentist\\*\nSwim lesson\n", size: 2 }]);
  });

  it("throws the placeholder's error from a nested string", () => {
    const params = { title: "t", note: "{{nope.x}}", count: 1, blocks: [] };
    expect(() => fillParams(params, scope, Params)).toThrow("{{nope.x}} has no value");
  });
});

describe("eachPathsAt", () => {
  const text = "A{{#each x.items}}B{{#each this.people}}C{{/each}}D{{/each}}E";
  it.each([
    ["A", []],
    ["B", [["x", "items"]]],
    ["C", [["x", "items"], ["this", "people"]]],
    ["D", [["x", "items"]]],
    ["E", []],
  ])("knows the blocks around %j", (mark, paths) => {
    expect(eachPathsAt(text, text.indexOf(mark))).toEqual(paths);
  });

  it("reads text that is still being written", () => {
    expect(eachPathsAt("{{#each x.items}}one {{this.", 22)).toEqual([["x", "items"]]);
    expect(eachPathsAt("{{/each}}{{#each }}", 19)).toEqual([[]]);
  });

  it("is not inside a block until after its opening", () => {
    expect(eachPathsAt("{{#each x.items}}", 0)).toEqual([]);
    expect(eachPathsAt("{{#each x.items}}", 16)).toEqual([]);
    expect(eachPathsAt("{{#each x.items}}", 17)).toEqual([["x", "items"]]);
  });
});

describe("renameInTemplate", () => {
  it.each([
    ["{{a.x}} and {{ a.x.y }}", "{{b.x}} and {{ b.x.y }}"],
    ["{{#each a.items}}{{this.a}}{{/each}}", "{{#each b.items}}{{this.a}}{{/each}}"],
    ["{{#each  a.items }}{{/each}}", "{{#each  b.items }}{{/each}}"],
    ["{{a}}", "{{b}}"],
    ["{{ab.x}} {{this.a}} {{c.a}}", "{{ab.x}} {{this.a}} {{c.a}}"],
    ["a.x {a.x} a", "a.x {a.x} a"],
    ["{{a.x", "{{a.x"],
    ["{{a x}} {{a.}}", "{{a x}} {{a.}}"],
  ])("turns %j into %j", (text, renamed) => {
    expect(renameInTemplate(text, "a", "b")).toBe(renamed);
  });
});
