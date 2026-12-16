import { describe, expect, it } from "vitest";
import { HouseholdResponseSchema, SetHouseholdTimeZoneRequestSchema } from "./household.js";

describe("household shapes", () => {
  it("reads a household with no zone", () => {
    const household = { id: "0190a000-0000-7000-8000-0000000000a0", name: "Placeholder", timeZone: null };
    expect(HouseholdResponseSchema.parse(household)).toEqual(household);
  });

  it("reads what was stored, even a zone this runtime would refuse and an empty name", () => {
    const household = { id: "0190a000-0000-7000-8000-0000000000a0", name: "", timeZone: "Mars/Olympus" };
    expect(HouseholdResponseSchema.parse(household)).toEqual(household);
  });

  it("refuses a household whose zone is left out", () => {
    const result = HouseholdResponseSchema.safeParse({ id: "0190a000-0000-7000-8000-0000000000a0", name: "Placeholder" });
    expect(result.error?.issues[0]?.path).toEqual(["timeZone"]);
  });

  it("refuses setting an unknown zone", () => {
    const result = SetHouseholdTimeZoneRequestSchema.safeParse({ timeZone: "Mars/Olympus" });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]).toMatchObject({ path: ["timeZone"], message: "Choose a time zone" });
  });
});
