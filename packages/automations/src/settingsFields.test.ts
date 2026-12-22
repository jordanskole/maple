import { registries, ScheduleSettingsSchema } from "@maple/library";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { durationFields, mailboxFields, settingsFields, settingsProblems, startingValues } from "./settingsFields.js";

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

  it("reads the mail actions' mailbox, search and most to return", () => {
    expect(settingsFields(registries.actions.get("searchEmail")!.params)).toEqual([
      { name: "mailbox", title: "Mailbox", required: true, input: "mailbox" },
      { name: "query", title: "Search", description: expect.stringContaining("https://support.google.com/mail/answer/7190"), required: true, input: "text" },
      { name: "max", title: "Most to return", required: false, default: 25, input: "number" },
    ]);
    expect(settingsFields(registries.actions.get("getNewEmail")!.params)).toMatchObject([
      { name: "mailbox", input: "mailbox", required: true },
      { name: "query", title: "Search (optional)", description: expect.stringContaining("can read the search"), required: false, input: "text" },
    ]);
  });

  it("asks for a mailbox to be chosen, not entered", () => {
    expect(settingsProblems(registries.actions.get("getNewEmail")!.params, {})).toEqual([{ path: "mailbox", message: "Choose a mailbox" }]);
  });

  it("can show every trigger and action Maple ships", () => {
    const schemas = [...[...registries.events.values()].flatMap((e) => e.settings ?? []), ...[...registries.actions.values()].map((a) => a.params)];
    expect(schemas.length).toBeGreaterThan(2);
    for (const schema of schemas) expect(() => settingsFields(schema)).not.toThrow();
  });

  it("finds the mailbox fields of every trigger and action Maple ships without throwing", () => {
    for (const event of registries.events.values()) if (event.settings) expect(() => mailboxFields(event.settings!), event.type).not.toThrow();
    for (const action of registries.actions.values()) expect(() => mailboxFields(action.params), action.type).not.toThrow();
    expect(mailboxFields(registries.actions.get("searchEmail")!.params)).toEqual(["mailbox"]);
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
