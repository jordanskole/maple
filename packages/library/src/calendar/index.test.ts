import { APPOINTMENT_CONFIRMED, AppointmentConfirmedDataSchema, createRegistries } from "@maple/schema";
import { describe, expect, it } from "vitest";
import { libraries, registries } from "../index.js";
import { appointmentConfirmed, calendar } from "./index.js";

describe("the calendar library", () => {
  it("describes the trigger", () => {
    expect(appointmentConfirmed.type).toBe(APPOINTMENT_CONFIRMED);
    expect(appointmentConfirmed.data).toBe(AppointmentConfirmedDataSchema);
    expect(createRegistries([...libraries, calendar]).events.has(APPOINTMENT_CONFIRMED)).toBe(true);
  });
  // `registries` is the one `src/index.ts` exports, built from `libraries`.
  it("is not offered until something emits it", () => expect(registries.events.has(APPOINTMENT_CONFIRMED)).toBe(false));
});
