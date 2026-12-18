import { addDays, AppointmentSummarySchema, defineAction, localDate, LocalDateSchema } from "@maple/schema";
import { z } from "zod";

/** `Friday, December 18`. */
function inWords(date: string): string {
  return new Intl.DateTimeFormat("en-US", { timeZone: "UTC", weekday: "long", month: "long", day: "numeric" }).format(new Date(`${date}T00:00:00Z`));
}

/** `2 appointments on Friday, December 18`. */
function summarize(count: number, dateLabel: string): string {
  if (count === 0) return `Nothing on the calendar for ${dateLabel}`;
  return `${count} ${count === 1 ? "appointment" : "appointments"} on ${dateLabel}`;
}

export const getAppointments = defineAction({
  type: "getAppointments",
  label: "Get the day's appointments",
  description: "What is on the household's calendar today or tomorrow.",
  params: z.object({ day: z.enum(["today", "tomorrow"]).default("today").meta({ title: "Day" }) }),
  permission: "read:calendar@household",
  output: z.object({
    date: LocalDateSchema.meta({ title: "Date" }),
    dateLabel: z.string().meta({ title: "Date in words" }),
    count: z.number().meta({ title: "How many" }),
    summary: z.string().meta({ title: "Summary" }),
    items: z.array(AppointmentSummarySchema).meta({ title: "Appointments" }),
  }),
  async run({ day }, { event, household }) {
    const timeZone = await household.timeZone();
    if (timeZone === null) throw new Error("Set the household's time zone first");
    // From the event, not the clock: a run that is late or tried again still means the same day.
    const today = localDate(new Date(event.time), timeZone);
    const date = day === "today" ? today : addDays(today, 1);
    const items = await household.listAppointments(date);
    const dateLabel = inWords(date);
    return { date, dateLabel, count: items.length, summary: summarize(items.length, dateLabel), items };
  },
});
