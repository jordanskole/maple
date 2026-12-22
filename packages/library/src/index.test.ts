import { jsonSchemaOf, resultFields, SETTING_FORMATS, validateAutomationConfig, type JsonSchemaNode, type ResultField } from "@maple/schema";
import { describe, expect, it } from "vitest";
import { libraries, registries } from "./index.js";

describe("the libraries Maple ships", () => {
  it("have no test entries", () => {
    const entries = [...registries.events.values(), ...registries.actions.values()];
    expect(entries.length).toBeGreaterThan(0);
    for (const entry of entries) expect(`${entry.type} ${entry.label} ${entry.description}`).not.toMatch(/test/i);
    expect(registries.actions.has("logNote")).toBe(false);
  });

  it("give each trigger and action a label", () => {
    expect(registries.events.get("Core.Schedule.Fired")?.label).toBe("On a schedule");
    expect(registries.actions.get("getForecast")?.label).toBe("Get the forecast");
    expect(registries.actions.get("wait")?.label).toBe("Wait");
    expect(registries.actions.get("waitUntil")?.label).toBe("Wait until");
    expect(registries.actions.get("searchEmail")?.label).toBe("Search email");
    expect(registries.actions.get("getNewEmail")?.label).toBe("Get new email");
  });

  it("give every result a title, since people pick them from a menu", () => {
    const untitled = (fields: ResultField[]): string[] =>
      fields.flatMap(({ path, label, items = [] }) => [...(label === path.at(-1) ? [label] : []), ...untitled(items)]);
    const results = [...[...registries.events.values()].map((event) => event.data), ...[...registries.actions.values()].flatMap((action) => action.output ?? [])];
    expect(results.flatMap((schema) => untitled(resultFields(schema)))).toEqual([]);
  });

  it("can write every action's params and output as JSON Schema: filling a step and the builder's menus read them", () => {
    for (const { type, params, output } of registries.actions.values()) {
      expect(() => jsonSchemaOf(params, "input"), `${type}'s params`).not.toThrow();
      if (output) expect(() => jsonSchemaOf(output, "output"), `${type}'s output`).not.toThrow();
    }
  });

  it("use only formats that the settings form and filling know", () => {
    const settings = [...[...registries.events.values()].flatMap((event) => event.settings ?? []), ...[...registries.actions.values()].map((action) => action.params)];
    const formatsIn = ({ format, properties = {}, items, anyOf = [], oneOf = [], $defs = {} }: JsonSchemaNode): string[] => [
      ...(format === undefined ? [] : [format]),
      ...[...Object.values(properties), ...(items ? [items] : []), ...anyOf, ...oneOf, ...Object.values($defs)].flatMap(formatsIn),
    ];
    const used = new Set(settings.flatMap((schema) => formatsIn(jsonSchemaOf(schema, "input"))));
    // Each known one is in use, so this also shows that the walk reaches inside a card.
    expect([...used].sort()).toEqual(Object.values(SETTING_FORMATS).sort());
    expect(used).toContain("mailbox");
  });

  it("include the chat and calendar actions, and no calendar trigger", () => {
    expect(registries.actions.get("postMessage")).toMatchObject({ label: "Post a message", permission: "create:message@self" });
    expect(registries.actions.get("getAppointments")).toMatchObject({ label: "Get the day's appointments", permission: "read:calendar@household" });
    expect([...registries.events.keys()]).toEqual(["Core.Schedule.Fired"]);
  });

  it("include the mail actions, each reading only the saver's own mail", () => {
    expect(libraries.map((library) => library.name)).toContain("mail");
    expect(registries.actions.get("searchEmail")).toMatchObject({ label: "Search email", permission: "read:mail@self" });
    expect(registries.actions.get("getNewEmail")).toMatchObject({ label: "Get new email", permission: "read:mail@self" });
  });

  it("accept the morning brief: a forecast and the day's appointments, posted as a card", () => {
    const brief = (items: string) =>
      validateAutomationConfig(
        {
          trigger: { eventType: "Core.Schedule.Fired", time: "07:00", timeZone: "America/Chicago" },
          actions: [
            { order: 0, name: "forecast", action: { type: "getForecast", place: "Chicago, IL" } },
            { order: 1, name: "appointments", action: { type: "getAppointments" } },
            {
              order: 2,
              action: {
                type: "postMessage",
                room: "01a252f3-3503-7000-8000-000000000001",
                text: "{{appointments.dateLabel}}: {{forecast.summary}}",
                card: { v: 1, blocks: [{ type: "heading", text: "{{appointments.count}} today" }, { type: "list", items }] },
              },
            },
          ],
        },
        registries,
      );
    expect(brief("{{#each appointments.items}}{{this.time}} {{this.title}}{{#each this.people}} {{this}}{{/each}}\n{{/each}}")).toMatchObject({ ok: true });
    expect(brief("{{#each appointments.items}}{{this.where}}{{/each}}")).toEqual({
      ok: false,
      issues: ["Action at order 2 (postMessage): card.blocks.1.items: {{this.where}} isn't a result of an earlier step"],
    });
  });

  it("include core, with the schedule trigger and wait", () => {
    expect(libraries.map((library) => library.name)).toContain("core");
    const result = validateAutomationConfig(
      {
        trigger: { eventType: "Core.Schedule.Fired", time: "08:00", timeZone: "America/Chicago" },
        actions: [{ order: 0, action: { type: "wait", durationMs: 1000 } }],
      },
      registries,
    );
    expect(result.ok).toBe(true);
  });

  it("give wait a positive duration", () => {
    const zero = registries.actions.get("wait")?.params.safeParse({ durationMs: 0 });
    expect(zero?.error?.issues[0]?.message).toBe("Enter a time longer than 0");
  });
});
