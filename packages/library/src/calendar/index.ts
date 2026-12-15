import { APPOINTMENT_CONFIRMED, AppointmentConfirmedDataSchema, defineEvent, type Library } from "@maple/schema";

/** No settings yet: "only this calendar" and the like come with the calendar API. */
export const appointmentConfirmed = defineEvent({
  type: APPOINTMENT_CONFIRMED,
  label: "An appointment is confirmed",
  description: "When an appointment is confirmed: a parent approves one, or someone adds one.",
  data: AppointmentConfirmedDataSchema,
});

/** Not in `libraries` yet: it joins them in the change that first emits the event. */
export const calendar: Library = { name: "calendar", events: [appointmentConfirmed], actions: [] };
