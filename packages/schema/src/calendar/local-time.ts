import { z } from "zod";

const DAY = 86_400_000;

const TIME = "([01]\\d|2[0-3]):[0-5]\\d";

/**
 * A local calendar date, such as `2026-12-14`. Checked as a real date from 1900 to 9998:
 * `Date.UTC` reads years below 100 as 19xx, and the day after 9999-12-31 has a five-digit year.
 */
export const LocalDateSchema = z.iso
  .date()
  .refine((value) => value >= "1900-01-01" && value < "9999-01-01", "Choose a year from 1900 to 9998");

/** A time of day to the minute, such as `07:30`. */
export const LocalTimeSchema = z.string().regex(new RegExp(`^${TIME}$`), "Choose a time");

/** A local wall-clock date and time to the minute, such as `2026-12-14T18:30`. No offset. */
export const LocalDateTimeSchema = z
  .string()
  .regex(new RegExp(`^\\d{4}-\\d{2}-\\d{2}T${TIME}$`))
  .refine((value) => LocalDateSchema.safeParse(value.slice(0, 10)).success, "Not a real date");

const formats = new Map<string, Intl.DateTimeFormat>();

function formatFor(timeZone: string): Intl.DateTimeFormat {
  let format = formats.get(timeZone);
  if (!format) {
    format = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
    formats.set(timeZone, format);
  }
  return format;
}

/** The wall clock in `timeZone` at that instant, read as if it were UTC. */
function wallClock(ms: number, timeZone: string): number {
  const parts = Object.fromEntries(formatFor(timeZone).formatToParts(ms).map((part) => [part.type, part.value]));
  return Date.UTC(
    Number(parts.year),
    Number(parts.month) - 1,
    Number(parts.day),
    Number(parts.hour),
    Number(parts.minute),
    Number(parts.second),
  );
}

/** The offset from UTC in `timeZone` at that instant, in milliseconds. */
const offsetAt = (ms: number, timeZone: string) => wallClock(ms, timeZone) - ms;

/**
 * The instant a local wall-clock time (`2026-12-14T18:30`) happens in `timeZone`.
 * Null when the clock skips that time that day (02:30 on a spring change). When
 * the clock repeats it (01:30 on a fall change), the first of the two.
 */
export function localToUtc(local: string, timeZone: string): Date | null {
  const guess = Date.parse(`${local}:00Z`);
  // The offsets a day either side are on both sides of any clock change.
  const found = [guess - DAY, guess + DAY]
    .map((near) => guess - offsetAt(near, timeZone))
    .filter((ms) => wallClock(ms, timeZone) === guess);
  return found.length === 0 ? null : new Date(Math.min(...found));
}

/**
 * Like `localToUtc`, but always an instant: a skipped time moves forward by the length
 * of the jump (02:30 on a spring change is 03:30), read at the offset in force before it.
 */
export function resolveLocalTime(local: string, timeZone: string): Date {
  const at = localToUtc(local, timeZone);
  if (at) return at;
  const guess = Date.parse(`${local}:00Z`);
  return new Date(guess - offsetAt(guess - DAY, timeZone));
}

/** The instant a local date starts in `timeZone`: midnight, or when the clock jumps where it skips midnight. */
export function startOfLocalDay(date: string, timeZone: string): Date {
  return resolveLocalTime(`${date}T00:00`, timeZone);
}

/** A local date `days` later (or earlier, when negative). */
export function addDays(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY).toISOString().slice(0, 10);
}

/** The local date of an instant on `timeZone`'s clock, as `YYYY-MM-DD`: `localDate(new Date(), zone)` is today there. */
export function localDate(instant: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(
    instant,
  );
  const part = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}`;
}
