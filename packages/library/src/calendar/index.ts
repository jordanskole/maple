import { APPOINTMENT_CONFIRMED, AppointmentConfirmedDataSchema, defineEvent, type Library } from "@maple/schema";
import { getAppointments } from "./get-appointments.js";

/** No settings yet: "only this calendar" and the like come with the calendar API. */
export const appointmentConfirmed = defineEvent({
  type: APPOINTMENT_CONFIRMED,
  label: "An appointment is confirmed",
  description: "When an appointment is confirmed: a parent approves one, or someone adds one.",
  data: AppointmentConfirmedDataSchema,
});

/** Without the trigger: it joins `events` in the change that first emits it, so nobody picks one that never fires. */
export const calendar: Library = { name: "calendar", events: [], actions: [getAppointments] };
