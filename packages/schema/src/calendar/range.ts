import type { Timing } from "./event.js";
import { addDays, resolveLocalTime, startOfLocalDay } from "./local-time.js";

/**
 * When an appointment happens, as instants, for sorting and "what's next". `end` is
 * exclusive. An all-day event takes the household's zone; the others carry their own.
 * A time TBD covers its whole day. A stored time the clock skips (the zone's rules changed
 * after it was written) is placed after the jump.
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
      const start = resolveLocalTime(timing.start, timing.timeZone);
      const end = timing.end === null ? start : resolveLocalTime(timing.end, timing.timeZone);
      // A stored skipped start can move past its end; the range then is an instant, never inverted.
      return { start, end: end < start ? start : end };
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
 * A timed event that ends at midnight does not touch the next day. The dates are on the
 * appointment's own clock: the household's for all-day, the event's zone for the others.
 * A 10pm event in Los Angeles is on the 18th here even when it is the 19th in Detroit.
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
