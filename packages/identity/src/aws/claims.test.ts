import { PLACEHOLDER_MEMBERS } from "@maple/schema";
import { describe, expect, it } from "vitest";
import { CLAIMS, memberClaims } from "./claims.js";

describe("memberClaims", () => {
  it("puts the member's id, household and name into the maple claims", () => {
    const parent = PLACEHOLDER_MEMBERS[0]!;
    expect(memberClaims(parent)).toEqual({
      [CLAIMS.memberId]: parent.id,
      [CLAIMS.householdId]: parent.householdId,
      [CLAIMS.displayName]: parent.displayName,
    });
  });

  it("uses the claim names fixed by the spec", () => {
    expect(CLAIMS).toEqual({
      memberId: "maple:memberId",
      householdId: "maple:householdId",
      displayName: "maple:displayName",
    });
  });

  it("refuses a member with no display name", () => {
    const parent = PLACEHOLDER_MEMBERS[0]!;
    expect(() => memberClaims({ ...parent, displayName: "" })).toThrow();
  });
});
