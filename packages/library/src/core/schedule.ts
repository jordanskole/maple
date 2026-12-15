import { defineEvent } from "@maple/schema";
import { z } from "zod";

export const DAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const;
export type Day = (typeof DAYS)[number];

function isTimeZone(name: string): boolean {
  // Intl also takes offsets such as "+05:00", which EventBridge Scheduler does not.
  if (!/^[A-Za-z]/.test(name)) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: name });
    return true;
  } catch {
    return false;
  }
}

/** `title` and `input` in the metadata tell the builder's form how to show each field. */
export const ScheduleSettingsSchema = z.object({
  time: z
    .string()
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Choose a time")
    .meta({ title: "Time", input: "time" }),
  days: z
    .array(z.enum(DAYS))
    .min(1, "Choose at least one day")
    .refine((days) => new Set(days).size === days.length, "Choose each day once")
    .overwrite((days) => [...days].sort((a, b) => DAYS.indexOf(a) - DAYS.indexOf(b)))
    .default([...DAYS])
    .meta({ title: "Days" }),
  timeZone: z.string().refine(isTimeZone, "Choose a time zone").meta({ title: "Time zone", input: "timeZone" }),
});

export type ScheduleSettings = z.output<typeof ScheduleSettingsSchema>;

const capitalized = (day: Day) => day[0]!.toUpperCase() + day.slice(1);

function describeDays(days: readonly Day[]): string {
  if (days.length === DAYS.length) return "Every day";
  if (days.join() === DAYS.slice(0, 5).join()) return "Weekdays";
  return days.map(capitalized).join(", ");
}

/** `Every day at 8:00 AM, America/Chicago`. */
export function describeSchedule({ time, days, timeZone }: ScheduleSettings): string {
  const [hour, minute] = time.split(":");
  const h = Number(hour);
  return `${describeDays(days)} at ${h % 12 || 12}:${minute} ${h < 12 ? "AM" : "PM"}, ${timeZone}`;
}

/** Addressed to one automation, so it never goes in the shared event store. */
export const scheduleFired = defineEvent({
  type: "Core.Schedule.Fired",
  label: "On a schedule",
  description: "At a set time, on the days you choose.",
  data: z.object({ scheduledAt: z.iso.datetime(), manual: z.boolean() }),
  settings: ScheduleSettingsSchema,
});
