import { z } from "zod";
import { AppointmentChangeContentSchema, AppointmentContentSchema, AppointmentSchema } from "../calendar/event.js";
import { addDays, LocalDateSchema } from "../calendar/local-time.js";

/** The most days one list may cover, counting both ends: two months, so a page can't ask for years. */
export const MAX_LIST_DAYS = 62;

/** `GET /v1/calendar/appointments?from&to`: the household's days, both ends included. */
export const ListAppointmentsQuerySchema = z
  .object({ from: LocalDateSchema, to: LocalDateSchema })
  .refine((q) => q.to >= q.from, { message: "The end is before the start", path: ["to"] })
  .refine((q) => q.to < q.from || addDays(q.from, MAX_LIST_DAYS - 1) >= q.to, {
    message: `Ask for ${MAX_LIST_DAYS} days or fewer`,
    path: ["to"],
  });
export type ListAppointmentsQuery = z.infer<typeof ListAppointmentsQuerySchema>;

/** A person an appointment names. `removed` people stay named on what already names them. */
export const CalendarMemberSchema = z.object({ id: z.uuid(), displayName: z.string(), removed: z.boolean() });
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

/** One appointment's latest version, with the people it names. */
export const AppointmentResponseSchema = z.object({ appointment: AppointmentSchema, members: z.array(CalendarMemberSchema) });
export type AppointmentResponse = z.infer<typeof AppointmentResponseSchema>;

/** `POST /v1/calendar/appointments`. */
export const CreateAppointmentRequestSchema = AppointmentContentSchema;
export type CreateAppointmentRequest = z.infer<typeof CreateAppointmentRequestSchema>;

/** `PUT /v1/calendar/appointments/:id`: a new version, made from `fromVersion`. The stored extensions are kept. */
export const ChangeAppointmentRequestSchema = z.object({
  fromVersion: z.number().int().positive(),
  content: AppointmentChangeContentSchema,
});
export type ChangeAppointmentRequest = z.infer<typeof ChangeAppointmentRequestSchema>;

/** `GET /v1/calendar/people`: the household's current people, for choosing who an appointment is about. */
export const CalendarPeopleResponseSchema = z.object({
  members: z.array(z.object({ id: z.uuid(), displayName: z.string() })),
});
export type CalendarPeopleResponse = z.infer<typeof CalendarPeopleResponseSchema>;
