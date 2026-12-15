import type { AppointmentStatus } from "@maple/schema";
import { describe, expectTypeOf, it } from "vitest";
import type { AppointmentStatus as StoredStatus } from "./generated/enums.js";

describe("appointment statuses", () => {
  // Checked by typecheck: a status added to only the table or only the schema fails here, not when a row is read.
  it("are the same in the table and the schema", () => expectTypeOf<StoredStatus>().toEqualTypeOf<AppointmentStatus>());
});
