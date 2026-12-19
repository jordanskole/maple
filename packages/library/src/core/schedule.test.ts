import { describe, expect, it } from "vitest";
import { describeSchedule, nextOccurrence, ScheduleSettingsSchema, scheduleFired, type ScheduleSettings } from "./schedule.js";

const ok: ScheduleSettings = { time: "08:00", days: ["mon"], timeZone: "America/Chicago" };

describe("ScheduleSettingsSchema", () => {
  it("defaults to every day", () => {
    expect(ScheduleSettingsSchema.parse({ time: "08:00", timeZone: "America/Chicago" }).days).toHaveLength(7);
  });

  it.each([{ time: "8:00" }, { time: "24:00" }, { days: [] }, { days: ["mon", "mon"] }, { timeZone: "Mars/Base" }, { timeZone: "" }])(
    "rejects %j",
    (bad) => {
      expect(ScheduleSettingsSchema.safeParse({ ...ok, ...bad }).success).toBe(false);
    },
  );

  it("puts the days in week order, so the same days always read the same", () => {
    expect(ScheduleSettingsSchema.parse({ ...ok, days: ["sat", "mon"] }).days).toEqual(["mon", "sat"]);
  });
});

describe("describeSchedule", () => {
  it.each<[ScheduleSettings["days"], string, string]>([
    [["mon", "tue", "wed", "thu", "fri", "sat", "sun"], "08:00", "Every day at 8:00 AM, America/Chicago"],
    [["mon", "tue", "wed", "thu", "fri"], "08:00", "Weekdays at 8:00 AM, America/Chicago"],
    [["mon", "sat"], "00:05", "Mon, Sat at 12:05 AM, America/Chicago"],
    [["sun"], "12:30", "Sun at 12:30 PM, America/Chicago"],
  ])("reads %j at %s as %s", (days, time, text) => {
    expect(describeSchedule({ ...ok, days, time })).toBe(text);
  });
});

describe("nextOccurrence", () => {
  // December 18, 2026 is a Friday, and Chicago is 6 hours behind UTC.
  it.each<[string, ScheduleSettings["days"], string, string, string]>([
    ["later today", ["fri"], "17:00", "2026-12-18T15:00:00Z", "2026-12-18T23:00:00Z"],
    ["the next chosen day", ["tue", "thu"], "17:00", "2026-12-18T15:00:00Z", "2026-12-22T23:00:00Z"],
    ["a later chosen day, when today's time has passed", ["tue", "thu"], "17:00", "2026-12-23T00:00:00Z", "2026-12-24T23:00:00Z"],
    ["a week later, when only today is chosen and its time has passed", ["fri"], "08:00", "2026-12-18T15:00:00Z", "2026-12-25T14:00:00Z"],
    ["a week later, at exactly the time", ["fri"], "09:00", "2026-12-18T15:00:00Z", "2026-12-25T15:00:00Z"],
    ["today by the zone's clock, not UTC's", ["fri"], "22:00", "2026-12-19T03:00:00Z", "2026-12-19T04:00:00Z"],
    ["the same clock time after clocks go back", ["sun"], "08:00", "2026-10-31T18:00:00Z", "2026-11-01T14:00:00Z"],
    ["the first of a time that clocks repeat", ["sun"], "01:30", "2026-10-31T18:00:00Z", "2026-11-01T06:30:00Z"],
    ["after the jump, for a time that clocks skip", ["sun"], "02:30", "2026-03-07T18:00:00Z", "2026-03-08T08:30:00Z"],
  ])("is %s", (_case, days, time, after, next) => {
    expect(nextOccurrence({ ...ok, days, time }, new Date(after))).toEqual(new Date(next));
  });
});

describe("scheduleFired", () => {
  it("is Core.Schedule.Fired and says when, and whether someone ran it by hand", () => {
    expect(scheduleFired.type).toBe("Core.Schedule.Fired");
    expect(scheduleFired.data.safeParse({ scheduledAt: "2026-12-12T14:00:00.000Z", manual: false }).success).toBe(true);
    expect(scheduleFired.data.safeParse({ scheduledAt: "8am", manual: false }).success).toBe(false);
  });
});
