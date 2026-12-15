import { describe, expect, it } from "vitest";
import { PLACEHOLDER_HOUSEHOLD, PLACEHOLDER_MEMBERS } from "./fixtures.js";
import { HouseholdSchema, MemberSchema } from "./member.js";

const UUID_V7 = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

describe("placeholder household", () => {
  it("parses as a household with a UUID v7 id", () => {
    expect(HouseholdSchema.parse(PLACEHOLDER_HOUSEHOLD)).toEqual(PLACEHOLDER_HOUSEHOLD);
    expect(PLACEHOLDER_HOUSEHOLD.id).toMatch(UUID_V7);
  });

  it("has a time zone, and a household may have none yet but never a made-up one", () => {
    expect(PLACEHOLDER_HOUSEHOLD.timeZone).toBe("America/Detroit");
    expect(HouseholdSchema.safeParse({ ...PLACEHOLDER_HOUSEHOLD, timeZone: null }).success).toBe(true);
    expect(HouseholdSchema.safeParse({ ...PLACEHOLDER_HOUSEHOLD, timeZone: "Mars/Base" }).success).toBe(false);
  });

  it("says no zone with null, never by leaving the key out", () => {
    const { timeZone: _, ...withoutZone } = PLACEHOLDER_HOUSEHOLD;
    expect(HouseholdSchema.safeParse(withoutZone).success).toBe(false);
  });

  it("has the five placeholder members, in order", () => {
    expect(PLACEHOLDER_MEMBERS.map((member) => member.displayName)).toEqual([
      "Parent A",
      "Parent B",
      "Kid 1",
      "Kid 2",
      "Kid 3",
    ]);
  });

  it("has two parents and three kids", () => {
    expect(PLACEHOLDER_MEMBERS.filter((member) => member.starterRole === "parent")).toHaveLength(2);
    expect(PLACEHOLDER_MEMBERS.filter((member) => member.starterRole === "kid")).toHaveLength(3);
  });

  it("uses unique UUID v7 ids in the same household", () => {
    const ids = PLACEHOLDER_MEMBERS.map((member) => member.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const member of PLACEHOLDER_MEMBERS) {
      const { starterRole: _starterRole, ...stored } = member;
      expect(MemberSchema.parse(member)).toEqual(stored);
      expect(member.id).toMatch(UUID_V7);
      expect(member.householdId).toBe(PLACEHOLDER_HOUSEHOLD.id);
    }
  });
});
