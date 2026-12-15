import { describe, expect, it } from "vitest";
import { CloudEventSchema } from "../events/cloud-event.js";
import { PLACEHOLDER_HOUSEHOLD, PLACEHOLDER_MEMBERS } from "../identity/fixtures.js";
import { APPOINTMENT_CONFIRMED, AppointmentConfirmedDataSchema, createAppointmentConfirmed } from "./confirmed.js";

const householdId = PLACEHOLDER_HOUSEHOLD.id;
const principalId = PLACEHOLDER_MEMBERS[0]!.id;
const appointmentId = "01a252f3-3500-7000-8000-000000000001";

describe("Calendar.Appointment.Confirmed", () => {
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
      type: "Calendar.Appointment.Confirmed",
      subject: appointmentId,
      time: "2026-12-12T14:00:00.000Z",
      householdid: householdId,
      principalid: principalId,
      data: { appointmentId, version: 2 },
    });
    expect(CloudEventSchema.parse(event)).toEqual(event);
    expect(event.type).toBe(APPOINTMENT_CONFIRMED);
  });
  it("drops anything but ids, so a reader on an older version takes data that gained a field", () =>
    expect(AppointmentConfirmedDataSchema.parse({ appointmentId, version: 2, title: "Concert" })).toEqual({ appointmentId, version: 2 }));
  it.each([
    ["an id that is not a UUID", { appointmentId: "42", version: 2 }],
    ["version 0", { appointmentId, version: 0 }],
    ["a fractional version", { appointmentId, version: 1.5 }],
  ])("refuses %s", (_, data) => expect(AppointmentConfirmedDataSchema.safeParse(data).success).toBe(false));
  it("won't build an event from a bad id, which would become its dedupe key", () =>
    expect(() =>
      createAppointmentConfirmed({ householdId, principalId, at: new Date() }, { appointmentId: "42", version: 2 }),
    ).toThrow());
});
