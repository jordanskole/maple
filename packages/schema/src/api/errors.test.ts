import { describe, expect, it } from "vitest";
import { ApiErrorBodySchema, FieldErrorsSchema } from "./errors.js";

describe("FieldErrorsSchema", () => {
  it("reads the field errors of a VALIDATION_ERROR", () => {
    const details = [{ path: "user.name", message: "Too short" }];
    expect(FieldErrorsSchema.parse(details)).toEqual(details);
  });

  it("refuses any other kind of details, which the error body itself still accepts", () => {
    for (const details of [{ field: "username" }, ["username"], [{ path: ["username"], message: "Too short" }]]) {
      expect(FieldErrorsSchema.safeParse(details).success).toBe(false);
      const body = { error: { code: "VALIDATION_ERROR", message: "No.", details } };
      expect(ApiErrorBodySchema.parse(body)).toEqual(body);
    }
  });
});
