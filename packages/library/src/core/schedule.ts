import { addDays, defineEvent, localDate, LocalTimeSchema, resolveLocalTime, TimeZoneSchema } from "@maple/schema";
import { z } from "zod";

export const DAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const;
export type Day = (typeof DAYS)[number];

/** `title` and `input` in the metadata tell the builder's form how to show each field. */
export const ScheduleSettingsSchema = z.object({
  time: LocalTimeSchema.meta({ title: "Time", input: "time" }),
  days: z
    .array(z.enum(DAYS))
    .min(1, "Choose at least one day")
    .refine((days) => new Set(days).size === days.length, "Choose each day once")
    .overwrite((days) => [...days].sort((a, b) => DAYS.indexOf(a) - DAYS.indexOf(b)))
    .default([...DAYS])
    .meta({ title: "Days" }),
  timeZone: TimeZoneSchema.meta({ title: "Time zone", input: "timeZone" }),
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

/** `DAYS` starts on Monday, `getUTCDay` on Sunday. */
const dayOf = (date: string) => DAYS[(new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7]!;

/** The first time the schedule matches strictly later than `after`: at most a week away, give or take a clock change. */
export function nextOccurrence({ time, days, timeZone }: ScheduleSettings, after: Date): Date {
  const today = localDate(after, timeZone);
  // Eight days, because today's time may have passed and today may be the only day chosen.
  for (let ahead = 0; ahead <= DAYS.length; ahead += 1) {
    const date = addDays(today, ahead);
    const at = resolveLocalTime(`${date}T${time}`, timeZone);
    if (days.includes(dayOf(date)) && at > after) return at;
  }
  throw new Error("No day is chosen");
}

/** Addressed to one automation, so it never goes in the shared event store. */
export const scheduleFired = defineEvent({
  type: "Core.Schedule.Fired",
  label: "On a schedule",
  description: "At a set time, on the days you choose.",
  data: z.object({ scheduledAt: z.iso.datetime().meta({ title: "Scheduled time" }), manual: z.boolean().meta({ title: "Started by hand" }) }),
  settings: ScheduleSettingsSchema,
});
