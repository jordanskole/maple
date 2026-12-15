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
