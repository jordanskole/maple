import { describe, expect, it } from "vitest";
import { CloudEventSchema } from "../events/cloud-event.js";
import { PLACEHOLDER_HOUSEHOLD, PLACEHOLDER_MEMBERS } from "../identity/fixtures.js";
import { APPOINTMENT_CONFIRMED, AppointmentConfirmedDataSchema, createAppointmentConfirmed } from "./confirmed.js";

const householdId = PLACEHOLDER_HOUSEHOLD.id;
const principalId = PLACEHOLDER_MEMBERS[0]!.id;
const appointmentId = "01a252f3-3500-7000-8000-000000000001";

describe("Calendar.Event.Confirmed", () => {
  it("is a CloudEvent that says which appointment, and nothing about it", () => {
    const event = createAppointmentConfirmed(
      { householdId, principalId, at: new Date("2026-12-12T14:00:00Z") },
      { appointmentId, version: 2 },
    );
    expect(event).toEqual({
      specversion: "1.0",
      datacontenttype: "application/json",
      scope: "household",
      id: `${appointmentId}-confirmed-2`, // the same version always gives the same id, so a repeat starts no second run
      source: `/households/${householdId}/appointments/${appointmentId}`,
      type: "Calendar.Event.Confirmed",
      subject: appointmentId,
      time: "2026-12-12T14:00:00.000Z",
      householdid: householdId,
      principalid: principalId,
      data: { appointmentId, version: 2 },
    });
    expect(CloudEventSchema.parse(event)).toEqual(event);
    expect(event.type).toBe(APPOINTMENT_CONFIRMED);
  });
  it("refuses anything but ids", () =>
    expect(AppointmentConfirmedDataSchema.safeParse({ appointmentId, version: 2, title: "Concert" }).success).toBe(false));
  it("refuses a version that is not a positive whole number", () =>
    expect(AppointmentConfirmedDataSchema.safeParse({ appointmentId, version: 0 }).success).toBe(false));
});
