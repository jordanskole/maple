import { z } from "zod";
import { createEvent, type CloudEvent } from "../events/cloud-event.js";

/** An appointment became confirmed: a parent approved an extracted one, or someone added one. */
export const APPOINTMENT_CONFIRMED = "Calendar.Appointment.Confirmed";

/**
 * Ids only: the run log keeps a trigger's data for good, so nothing the appointment says goes in it.
 * Not strict: a field added later is dropped by older readers, and `createAppointmentConfirmed` builds the data from these two.
 */
export const AppointmentConfirmedDataSchema = z.object({
  appointmentId: z.uuid(),
  version: z.number().int().positive(),
});
export type AppointmentConfirmedData = z.infer<typeof AppointmentConfirmedDataSchema>;

/**
 * The event for one confirmed version. Its id comes from the appointment and the
 * version, so sending it again for the same version starts no second run.
 * `ref.at` is when that version was saved, never "now": the event store files an event
 * by its time, so a retry with a later time would be stored a second time.
 */
export function createAppointmentConfirmed(
  ref: { householdId: string; principalId: string; at: Date },
  data: AppointmentConfirmedData,
): CloudEvent {
  const { appointmentId, version } = AppointmentConfirmedDataSchema.parse(data);
  return createEvent({
    id: `${appointmentId}-confirmed-${version}`,
    source: `/households/${ref.householdId}/appointments/${appointmentId}`,
    type: APPOINTMENT_CONFIRMED,
    subject: appointmentId,
    time: ref.at.toISOString(),
    householdid: ref.householdId,
    principalid: ref.principalId,
    data: { appointmentId, version },
  });
}
