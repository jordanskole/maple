import type { AgendaEntry } from "@maple/calendar";
import { toUtcRange } from "@maple/schema";

/** The city of a zone name: `America/Los_Angeles` → "Los Angeles". */
export function zoneCity(timeZone: string): string {
  return (timeZone.split("/").pop() ?? timeZone).replaceAll("_", " ");
}

/** Every zone this browser knows, for a picker, with `current` first when the browser doesn't list it. */
export function timeZoneOptions(current: string): { value: string; label: string }[] {
  const all = Intl.supportedValuesOf("timeZone");
  return (all.includes(current) ? all : [current, ...all]).map((zone) => ({ value: zone, label: zone.replaceAll("_", " ") }));
}

/** A row's time: on the household's clock, naming another zone's city. */
export function formatEntryTime(entry: AgendaEntry, timeZone: string): string {
  const { timing } = entry.appointment;
  if (entry.continues) return "Continues";
  switch (timing.kind) {
    case "allDay":
      return entry.part ? `All day (${entry.part.day} of ${entry.part.of})` : "All day";
    case "timeTbd":
      return "Time TBD";
    case "timed": {
      const time = new Intl.DateTimeFormat("en-US", { timeZone, hour: "numeric", minute: "2-digit" }).format(
        toUtcRange(timing, timeZone).start,
      );
      return timing.timeZone === timeZone ? time : `${time} (${zoneCity(timing.timeZone)})`;
    }
  }
}

/** A day's heading, `Wed Dec 16`, with "Today ·" in front of today's. Both dates are on the household's clock. */
export function formatDayHeading(date: string, today: string): string {
  // Noon UTC is the same date in every zone, and the date is read back in UTC.
  const label = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", weekday: "short", month: "short", day: "numeric" })
    .format(new Date(`${date}T12:00:00Z`))
    .replace(",", "");
  return date === today ? `Today · ${label}` : label;
}
