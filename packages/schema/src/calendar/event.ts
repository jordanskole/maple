import { z } from "zod";
import { MemberIdSchema } from "../identity/member.js";
import { LocalDateSchema, LocalDateTimeSchema, localToUtc } from "./local-time.js";
import { isTimeZone, TimeZoneSchema } from "./time-zone.js";

const SKIPPED = "The clock skips this time that day";

/** One or more whole days. `endInclusive` is the last day covered (the same as `start` for one day). */
export const AllDayTimingSchema = z
  .strictObject({
    kind: z.literal("allDay"),
    start: LocalDateSchema,
    endInclusive: LocalDateSchema,
  })
  .refine((t) => t.endInclusive >= t.start, { message: "The last day is before the first", path: ["endInclusive"] });

/**
 * A known start time. `end` null means no end time was given. It may cross midnight.
 * Both times must happen in `timeZone`: a time the clock skips is refused, not moved.
 * A time the clock repeats means the first of the two.
 */
export const TimedTimingSchema = z
  .strictObject({
    kind: z.literal("timed"),
    start: LocalDateTimeSchema,
    end: LocalDateTimeSchema.nullable(),
    timeZone: TimeZoneSchema,
  })
  .superRefine((t, ctx) => {
    if (t.end !== null && t.end <= t.start) ctx.addIssue({ code: "custom", message: "It ends before it starts", path: ["end"] });
    if (!isTimeZone(t.timeZone)) return;
    for (const field of ["start", "end"] as const) {
      const local = t[field];
      // A malformed time already has its own issue, and Zod still runs this refinement.
      if (local === null || !LocalDateTimeSchema.safeParse(local).success) continue;
      if (localToUtc(local, t.timeZone) === null) ctx.addIssue({ code: "custom", message: SKIPPED, path: [field] });
    }
  });

/** The date is known, the time is not yet ("time TBD"). */
export const TimeTbdTimingSchema = z.strictObject({
  kind: z.literal("timeTbd"),
  date: LocalDateSchema,
  timeZone: TimeZoneSchema,
});

export const TimingSchema = z.discriminatedUnion("kind", [AllDayTimingSchema, TimedTimingSchema, TimeTbdTimingSchema]);
export type Timing = z.infer<typeof TimingSchema>;

export const SchoolEventExtSchema = z.object({
  // No school and half days are not here: they are day facts (day calendars spec).
  kind: z.enum(["event", "conference", "test", "field_trip", "other"]),
  parentAttendance: z.enum(["required", "optional", "none", "unknown"]),
});

/**
 * Typed, namespaced extensions (JSCalendar's vendor properties, done as Zod).
 * Not strict, like the appointment itself: a key added later is dropped by older readers, not refused.
 * The timings are strict so one kind's fields cannot ride on another; a new need there is a new `kind`.
 */
export const AppointmentExtensionsSchema = z.object({
  school: SchoolEventExtSchema.optional(),
});

export const AppointmentStatusSchema = z.enum(["confirmed", "tentative", "cancelled"]);
export type AppointmentStatus = z.infer<typeof AppointmentStatusSchema>;

/** One version of an appointment. Cancelling one is a new version with `status: "cancelled"`. */
export const AppointmentSchema = z.object({
  /** The appointment's permanent id (UUID v7). Never changes. */
  id: z.uuid(),
  /** Version number, starting at 1. */
  version: z.number().int().positive(),
  /** Plain text, as are `description` and `location`. Limits are set now: stored versions are kept for good. */
  title: z.string().trim().min(1).max(200),
  description: z.string().max(10_000).nullable(),
  location: z.string().max(500).nullable(),
  /** Web links only: a `javascript:` link from mail is refused. */
  url: z.url({ protocol: /^https?$/ }).nullable(),
  timing: TimingSchema,
  status: AppointmentStatusSchema,
  /** Members the appointment is about (the kids, a parent). Not iCalendar attendees. */
  memberIds: z.array(MemberIdSchema),
  extensions: AppointmentExtensionsSchema,
});
export type Appointment = z.infer<typeof AppointmentSchema>;

/** What an appointment says: everything but its id and version, which the store gives it. */
export const AppointmentContentSchema = AppointmentSchema.omit({ id: true, version: true });
export type AppointmentContent = z.infer<typeof AppointmentContentSchema>;
