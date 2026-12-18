import { describe, expect, it } from "vitest";
import { z } from "zod";
import { availableResults, itemFieldsAt, resultFields } from "./results.js";
import { fakeRegistries, fixtureNestedOutput, fixtureOutput } from "./test-fixtures.js";

describe("resultFields", () => {
  it("lists a schema's fields with titles and lists", () => {
    expect(resultFields(fixtureOutput)).toEqual([
      { path: ["summary"], label: "Summary", kind: "value" },
      { path: ["high"], label: "high", kind: "value" },
      { path: ["items"], label: "Items", kind: "list", items: [{ path: ["title"], label: "Title", kind: "value" }] },
    ]);
  });

  it("gives a list of strings no item fields", () => {
    expect(resultFields(z.object({ names: z.array(z.string()) }))).toEqual([{ path: ["names"], label: "names", kind: "list", items: [] }]);
  });

  it("flattens nested objects to dotted paths", () => {
    expect(resultFields(z.object({ today: z.object({ high: z.number(), low: z.number() }) }))).toEqual([
      { path: ["today", "high"], label: "high", kind: "value" },
      { path: ["today", "low"], label: "low", kind: "value" },
    ]);
  });

  it("offers nullable and optional fields", () => {
    expect(resultFields(z.object({ a: z.string().nullable(), b: z.number().optional(), c: z.array(z.string()).nullable() }))).toEqual([
      { path: ["a"], label: "a", kind: "value" },
      { path: ["b"], label: "b", kind: "value" },
      { path: ["c"], label: "c", kind: "list", items: [] },
    ]);
  });

  it("offers nothing for a schema that is not an object, or cannot be written as JSON Schema", () => {
    expect(resultFields(z.null())).toEqual([]);
    expect(resultFields(z.object({ when: z.date() }))).toEqual([]);
  });

  it("leaves out a list whose items a placeholder can't show: lists, or more than one kind of object", () => {
    const either = z.union([z.object({ a: z.string() }), z.object({ b: z.string() })]);
    const schema = z.object({ name: z.string(), rows: z.array(z.array(z.string())), either: z.array(either), ids: z.array(z.union([z.string(), z.number()])) });
    expect(resultFields(schema)).toEqual([
      { path: ["name"], label: "name", kind: "value" },
      { path: ["ids"], label: "ids", kind: "list", items: [] },
    ]);
  });

  it("leaves out a field whose key a path can't name", () => {
    const inner = z.object({ "a.b": z.string(), ok: z.string() });
    expect(resultFields(z.object({ "max temp": z.number(), "c.d": inner, list: z.array(inner) }))).toEqual([
      { path: ["list"], label: "list", kind: "list", items: [{ path: ["ok"], label: "ok", kind: "value" }] },
    ]);
  });

  it("stops where a schema repeats inside itself", () => {
    const Folder = z.object({
      name: z.string(),
      get folders() {
        return z.array(Folder);
      },
      get parent() {
        return Folder.nullable();
      },
    });
    const name = { path: ["name"], label: "name", kind: "value" };
    expect(resultFields(Folder)).toEqual([name]);
    expect(resultFields(z.object({ top: Folder, all: z.array(Folder) }))).toEqual([
      { path: ["top", "name"], label: "name", kind: "value" },
      { path: ["all"], label: "all", kind: "list", items: [name] },
    ]);
  });
});

describe("availableResults", () => {
  const config = {
    trigger: { eventType: "Test.Thing.Happened" },
    actions: [
      { order: 3, name: "later", action: { type: "fixtureSource" } },
      { order: 0, name: "first", action: { type: "fixtureSource" } },
      { order: 1, action: { type: "fixtureSource" } },
      { order: 2, name: "noOutput", action: { type: "fixtureNested" } },
    ],
  };

  it("has the trigger and only earlier named steps, in order", () => {
    const results = availableResults(config, fakeRegistries, 3);
    expect(results.map((r) => r.name)).toEqual(["trigger", "first", "noOutput"]);
    expect(results[1]).toEqual({ name: "first", label: "Get the fixture", fields: resultFields(fixtureOutput) });
    expect(results[2]!.fields).toEqual(resultFields(fixtureNestedOutput));
  });

  it("has only the trigger for the first step", () => {
    expect(availableResults(config, fakeRegistries, 0).map((r) => r.name)).toEqual(["trigger"]);
  });

  it("gives the trigger its data and the event's time", () => {
    expect(availableResults(config, fakeRegistries, 0)[0]).toEqual({
      name: "trigger",
      label: "Thing happened",
      fields: [
        { path: ["n"], label: "n", kind: "value" },
        { path: ["time"], label: "Time", kind: "value" },
      ],
    });
  });

  it("lets the event's time win over a data field called time", () => {
    const registries = {
      ...fakeRegistries,
      events: new Map([["Test.Thing.Happened", { type: "Test.Thing.Happened", label: "x", description: "x", data: z.object({ time: z.string(), n: z.number() }) }]]),
    };
    expect(availableResults(config, registries, 0)[0]!.fields).toEqual([
      { path: ["n"], label: "n", kind: "value" },
      { path: ["time"], label: "Time", kind: "value" },
    ]);
  });

  it("leaves out the trigger when its event is not registered", () => {
    const unknown = { ...config, trigger: { eventType: "Other.Thing.Happened" } };
    expect(availableResults(unknown, fakeRegistries, 0)).toEqual([]);
  });
});

describe("itemFieldsAt", () => {
  const config = {
    trigger: { eventType: "Test.Thing.Happened" },
    actions: [
      { order: 0, name: "first", action: { type: "fixtureSource" } },
      { order: 1, name: "nested", action: { type: "fixtureNested" } },
    ],
  };
  const results = availableResults(config, fakeRegistries, 2);
  const at = (text: string) => itemFieldsAt(text, text.length, results);

  it("has the fields of an item of the list around it", () => {
    expect(at("{{#each first.items}}")).toEqual([{ path: ["title"], label: "Title", kind: "value" }]);
  });

  it("has those of the innermost list, and none for a list of strings", () => {
    expect(at("{{#each nested.groups}}")?.map(({ label, kind }) => [label, kind])).toEqual([["name", "value"], ["people", "list"]]);
    expect(at("{{#each nested.groups}}{{#each this.people}}")).toEqual([]);
  });

  it("has nothing outside a list, or inside one that isn't a result", () => {
    expect(at("")).toBeUndefined();
    expect(at("{{#each first.items}}{{/each}}")).toBeUndefined();
    expect(at("{{#each first.summary}}")).toBeUndefined();
    expect(at("{{#each gone.items}}")).toBeUndefined();
    expect(at("{{#each nested.groups}}{{#each this.gone}}")).toBeUndefined();
  });
});
