import { describe, expect, it } from "vitest";
import { describeSchedule, ScheduleSettingsSchema, scheduleFired, type ScheduleSettings } from "./schedule.js";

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

describe("scheduleFired", () => {
  it("is Core.Schedule.Fired and says when, and whether someone ran it by hand", () => {
    expect(scheduleFired.type).toBe("Core.Schedule.Fired");
    expect(scheduleFired.data.safeParse({ scheduledAt: "2026-12-12T14:00:00.000Z", manual: false }).success).toBe(true);
    expect(scheduleFired.data.safeParse({ scheduledAt: "8am", manual: false }).success).toBe(false);
  });
});
