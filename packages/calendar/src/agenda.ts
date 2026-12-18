import { addDays, localDate, toUtcRange, type Appointment } from "@maple/schema";

/**
 * One row of a day. `part` numbers the days of an all-day appointment over several days (from its own start, even
 * before the range). `continues` marks the later days of a timed appointment that crosses midnight.
 */
export type AgendaEntry = { appointment: Appointment; part: { day: number; of: number } | null; continues: boolean };

export type AgendaDay = { date: string; entries: AgendaEntry[] };

const KIND_ORDER = { allDay: 0, timeTbd: 1, timed: 2 } as const;

/** Every date from `first` to `last`, inclusive. */
function datesFrom(first: string, last: string): string[] {
  const dates: string[] = [];
  for (let date = first; date <= last; date = addDays(date, 1)) dates.push(date);
  return dates;
}

/** The household-clock days an appointment is on, each with how it shows that day. */
function daysOf(appointment: Appointment, timeZone: string): { date: string; entry: AgendaEntry }[] {
  const { timing } = appointment;
  switch (timing.kind) {
    case "allDay": {
      const dates = datesFrom(timing.start, timing.endInclusive);
      return dates.map((date, i) => ({
        date,
        entry: { appointment, part: dates.length > 1 ? { day: i + 1, of: dates.length } : null, continues: false },
      }));
    }
    case "timeTbd":
      // A date with no time yet: shown on that date.
      return [{ date: timing.date, entry: { appointment, part: null, continues: false } }];
    case "timed": {
      const { start, end } = toUtcRange(timing, timeZone);
      const first = localDate(start, timeZone);
      // `end` is exclusive: one that ends at midnight is not on the next day. One with no end is on its start day.
      const last = end > start ? localDate(new Date(end.getTime() - 1), timeZone) : first;
      return datesFrom(first, last).map((date) => ({ date, entry: { appointment, part: null, continues: date !== first } }));
    }
  }
}

/**
 * Groups appointments into the household's days from `from` to `to`, for an agenda: each day an appointment is on gets
 * a row. Days with nothing are left out. Within a day: all-day, then time TBD, then timed, each by when it starts, then
 * by title.
 */
export function agendaDays(appointments: Appointment[], timeZone: string, range: { from: string; to: string }): AgendaDay[] {
  const byDate = new Map<string, AgendaEntry[]>();
  for (const appointment of appointments) {
    for (const { date, entry } of daysOf(appointment, timeZone)) {
      if (date < range.from || date > range.to) continue;
      const entries = byDate.get(date);
      if (entries) entries.push(entry);
      else byDate.set(date, [entry]);
    }
  }
  const startOf = (entry: AgendaEntry) => toUtcRange(entry.appointment.timing, timeZone).start.getTime();
  return [...byDate.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([date, entries]) => ({
    date,
    entries: entries
      .sort(
        (a, b) =>
          KIND_ORDER[a.appointment.timing.kind] - KIND_ORDER[b.appointment.timing.kind] ||
          startOf(a) - startOf(b) ||
          // A fixed locale, so the order is the same everywhere.
          a.appointment.title.localeCompare(b.appointment.title, "en"),
      ),
  }));
}
