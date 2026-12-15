import type { Timing } from "./event.js";
import { addDays, localToUtc, startOfLocalDay } from "./local-time.js";

function instant(local: string, timeZone: string): Date {
  const at = localToUtc(local, timeZone);
  // TimingSchema refuses a time the clock skips, so a parsed timing never gets here.
  if (at === null) throw new Error(`${local} does not happen in ${timeZone}`);
  return at;
}

/**
 * When an appointment happens, as instants, for sorting and "what's next". `end` is
 * exclusive. An all-day event takes the household's zone; the others carry their own.
 * A time TBD covers its whole day.
 *
 * A timed event with no end is an instant: `end` equals `start`. (The deferred publishing
 * spec gives outside calendars a one-hour end; the calendar screen shows none.) To test
 * whether it falls in a range, use `rangeStart <= start < rangeEnd`: the usual overlap
 * test, `end > rangeStart`, never matches an instant on the range's start.
 */
export function toUtcRange(timing: Timing, householdTimeZone: string): { start: Date; end: Date } {
  switch (timing.kind) {
    case "allDay":
      return {
        start: startOfLocalDay(timing.start, householdTimeZone),
        end: startOfLocalDay(addDays(timing.endInclusive, 1), householdTimeZone),
      };
    case "timed": {
      const start = instant(timing.start, timing.timeZone);
      return { start, end: timing.end === null ? start : instant(timing.end, timing.timeZone) };
    }
    case "timeTbd":
      return {
        start: startOfLocalDay(timing.date, timing.timeZone),
        end: startOfLocalDay(addDays(timing.date, 1), timing.timeZone),
      };
  }
}

/**
 * The first and last local dates an appointment touches, for looking it up by date.
 * A timed event that ends at midnight does not touch the next day.
 */
export function timingDates(timing: Timing): { start: string; end: string } {
  switch (timing.kind) {
    case "allDay":
      return { start: timing.start, end: timing.endInclusive };
    case "timeTbd":
      return { start: timing.date, end: timing.date };
    case "timed": {
      const start = timing.start.slice(0, 10);
      if (timing.end === null) return { start, end: start };
      const endDate = timing.end.slice(0, 10);
      const last = timing.end.endsWith("T00:00") ? addDays(endDate, -1) : endDate;
      return { start, end: last < start ? start : last };
    }
  }
}
