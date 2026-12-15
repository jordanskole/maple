import { z } from "zod";

/** True for an IANA zone name, such as `America/Detroit`. */
export function isTimeZone(name: string): boolean {
  // Intl also takes offsets such as "+05:00", which EventBridge Scheduler does not.
  if (!/^[A-Za-z]/.test(name)) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: name });
    return true;
  } catch {
    return false;
  }
}

/** An IANA zone name, such as `America/Detroit`. */
export const TimeZoneSchema = z.string().refine(isTimeZone, "Choose a time zone");

/**
 * A household's stored zone, read leniently: one this runtime's `Intl` doesn't know counts as
 * none, so a household is never refused for it. `TimeZoneSchema` checks what is written.
 * An appointment's own zone is not read this way: `AppointmentSchema` still checks it, and is
 * lenient only about a skipped time. Null can't tell "never chosen" from "unknown here".
 */
export function storedTimeZone(stored: string | null): string | null {
  return stored !== null && isTimeZone(stored) ? stored : null;
}
