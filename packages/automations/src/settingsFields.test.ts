import { registries, ScheduleSettingsSchema } from "@maple/library";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { durationFields, settingsFields, startingValues } from "./settingsFields.js";

const DAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];

describe("settingsFields", () => {
  it("reads the schedule's settings", () => {
    expect(settingsFields(ScheduleSettingsSchema)).toEqual([
      { name: "time", title: "Time", required: true, input: "time" },
      { name: "days", title: "Days", required: false, default: DAYS, input: "multiSelect", options: DAYS },
      { name: "timeZone", title: "Time zone", required: true, input: "timeZone" },
    ]);
  });

  it("reads an action's params", () => {
    expect(settingsFields(registries.actions.get("getForecast")!.params)).toMatchObject([
      { name: "place", title: "Place", description: expect.stringContaining("postcode"), required: true, input: "text" },
      { name: "units", title: "Units", required: false, default: "fahrenheit", input: "select", options: ["fahrenheit", "celsius"] },
    ]);
    expect(settingsFields(registries.actions.get("wait")!.params)).toMatchObject([{ name: "durationMs", title: "How long", input: "duration" }]);
  });

  it("reads the post action's room, Markdown and card", () => {
    expect(settingsFields(registries.actions.get("postMessage")!.params)).toEqual([
      { name: "room", title: "Room", required: true, input: "room" },
      { name: "text", title: "Message", description: expect.stringContaining("notifications"), required: true, input: "markdown" },
      { name: "card", title: "Card", required: false, input: "card" },
    ]);
    expect(settingsFields(z.object({ items: z.string().meta({ format: "markdownList" }) }))).toMatchObject([{ input: "markdownList" }]);
  });

  it("can show every trigger and action Maple ships", () => {
    const schemas = [...[...registries.events.values()].flatMap((e) => e.settings ?? []), ...[...registries.actions.values()].map((a) => a.params)];
    expect(schemas.length).toBeGreaterThan(2);
    for (const schema of schemas) expect(() => settingsFields(schema)).not.toThrow();
  });

  it("refuses a field it has no input for, rather than leaving it out", () => {
    expect(() => settingsFields(z.object({ nested: z.object({ a: z.string() }) }))).toThrow(/nested/);
  });
});

describe("startingValues", () => {
  it("fills in defaults and the browser's time zone", () => {
    expect(startingValues(ScheduleSettingsSchema)).toEqual({
      time: "",
      days: DAYS,
      timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    });
  });
});

describe("durationFields", () => {
  it("finds the times in milliseconds, without throwing on a field the form can't show", () => {
    const schema = z.object({ nested: z.object({ a: z.string() }), ms: z.number().meta({ input: "duration" }), text: z.string().meta({ input: "duration" }) });
    expect(durationFields(schema)).toEqual(["ms"]);
  });

  it("finds none in a schema JSON Schema can't describe, rather than throwing", () => {
    expect(durationFields(z.object({ at: z.date(), ms: z.number().meta({ input: "duration" }) }))).toEqual([]);
  });
});
