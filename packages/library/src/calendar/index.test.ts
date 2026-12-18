import { APPOINTMENT_CONFIRMED, AppointmentConfirmedDataSchema } from "@maple/schema";
import { describe, expect, it } from "vitest";
import { registries } from "../index.js";
import { appointmentConfirmed } from "./index.js";

describe("the calendar library", () => {
  it("describes the trigger", () => {
    expect(appointmentConfirmed.type).toBe(APPOINTMENT_CONFIRMED);
    expect(appointmentConfirmed.data).toBe(AppointmentConfirmedDataSchema);
  });
  // `registries` is the one `src/index.ts` exports, built from `libraries`.
  it("does not offer the trigger until something emits it", () => expect(registries.events.has(APPOINTMENT_CONFIRMED)).toBe(false));
});
