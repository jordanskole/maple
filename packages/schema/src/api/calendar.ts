import { z } from "zod";
import { AppointmentChangeContentSchema, AppointmentContentSchema, AppointmentSchema } from "../calendar/event.js";
import { addDays, LocalDateSchema } from "../calendar/local-time.js";
import { MemberIdSchema } from "../identity/member.js";

/** The most days one list may cover, counting both ends: two months, so a page can't ask for years. */
export const MAX_LIST_DAYS = 62;

// Zod runs these even when a date has failed its own check, and `addDays` throws on a bad one, so each refine skips the range until both dates are real.
const realDates = (q: { from: string; to: string }) =>
  LocalDateSchema.safeParse(q.from).success && LocalDateSchema.safeParse(q.to).success;

/** `GET /v1/calendar/appointments?from&to`: the household's days, both ends included. */
export const ListAppointmentsQuerySchema = z
  .object({ from: LocalDateSchema, to: LocalDateSchema })
  .refine((q) => !realDates(q) || q.to >= q.from, { message: "The end is before the start", path: ["to"] })
  .refine((q) => !realDates(q) || q.to < q.from || addDays(q.from, MAX_LIST_DAYS - 1) >= q.to, {
    message: `Ask for ${MAX_LIST_DAYS} days or fewer`,
    path: ["to"],
  });
export type ListAppointmentsQuery = z.infer<typeof ListAppointmentsQuerySchema>;

/** A person the calendar can name. `displayName` is read as any string, not `MemberSchema`'s non-empty one: a read shape never refuses what was stored. */
export const CalendarPersonSchema = z.object({ id: MemberIdSchema, displayName: z.string() });
export type CalendarPerson = z.infer<typeof CalendarPersonSchema>;

/** A person an appointment names. `removed` people stay named on what already names them. */
export const CalendarMemberSchema = CalendarPersonSchema.extend({ removed: z.boolean() });
export type CalendarMember = z.infer<typeof CalendarMemberSchema>;

/**
 * The appointments on the asked-for days of the household's clock, confirmed and tentative,
 * with the people they name. `timeZone` null means the household has none yet, and the list is empty.
 */
export const AppointmentListResponseSchema = z.object({
  timeZone: z.string().nullable(),
  appointments: z.array(AppointmentSchema),
  members: z.array(CalendarMemberSchema),
});
export type AppointmentListResponse = z.infer<typeof AppointmentListResponseSchema>;

/**
 * The list as a client reads it. Any appointment that fails `AppointmentSchema` is left out and
 * flagged in `unreadable`, so one doesn't blank the list. The usual cause is a newer writer: a zone
 * this runtime's time zone data lacks, or a timing kind it doesn't know. A `timeZone` that isn't a
 * string or null, malformed `members` or a non-list still fail the whole response: that is a broken API.
 * The household's zone is not checked here, so one this runtime doesn't know still passes.
 */
export const AppointmentListReadSchema = AppointmentListResponseSchema.extend({
  appointments: z.array(AppointmentSchema.nullable().catch(null)),
}).transform(({ appointments, ...rest }) => {
  const readable = appointments.filter((appointment) => appointment !== null);
  return { ...rest, appointments: readable, unreadable: readable.length < appointments.length };
});
export type AppointmentListRead = z.output<typeof AppointmentListReadSchema>;

/** Who saved a version: the person, and the app they used, when it was one. Both null when the version's author is unknown. */
export const AppointmentSavedBySchema = z.object({ name: z.string().nullable(), appName: z.string().nullable() });
export type AppointmentSavedBy = z.infer<typeof AppointmentSavedBySchema>;

/** One appointment's latest version, with the people it names and who saved it. */
export const AppointmentResponseSchema = z.object({
  appointment: AppointmentSchema,
  members: z.array(CalendarMemberSchema),
  // Default, so a browser still running this code reads an answer from the previous API, which leaves savedBy out.
  // The output type still requires the field, so the API can't forget to send it. Remove the default once no release
  // without savedBy could be put back.
  savedBy: AppointmentSavedBySchema.default({ name: null, appName: null }),
});
export type AppointmentResponse = z.infer<typeof AppointmentResponseSchema>;

/** `POST /v1/calendar/appointments`. */
export const CreateAppointmentRequestSchema = AppointmentContentSchema;
export type CreateAppointmentRequest = z.infer<typeof CreateAppointmentRequestSchema>;

/** `PUT /v1/calendar/appointments/:id`: a new version, made from `fromVersion`. The stored extensions are kept. */
export const ChangeAppointmentRequestSchema = z.object({
  fromVersion: AppointmentSchema.shape.version,
  content: AppointmentChangeContentSchema,
});
export type ChangeAppointmentRequest = z.infer<typeof ChangeAppointmentRequestSchema>;

/** `GET /v1/calendar/people`: the household's current people, for choosing who an appointment is about. */
export const CalendarPeopleResponseSchema = z.object({
  members: z.array(CalendarPersonSchema),
});
export type CalendarPeopleResponse = z.infer<typeof CalendarPeopleResponseSchema>;
