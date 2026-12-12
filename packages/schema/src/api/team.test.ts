import { describe, expect, it } from "vitest";
import {
  AssignRolesRequestSchema,
  CreateMemberRequestSchema,
  DisplayNameSchema,
  SessionSchema,
  UsernameSchema,
} from "./team.js";

const ID_A = "0190a000-0000-7000-8000-000000000001";
const ID_B = "0190a000-0000-7000-8000-000000000002";

describe("UsernameSchema", () => {
  it("trims and lowercases usernames", () => {
    expect(UsernameSchema.parse(" Kid-1 ")).toBe("kid-1");
  });

  it("refuses a username with @ or inner spaces", () => {
    expect(UsernameSchema.safeParse("a@b.co").success).toBe(false);
    expect(UsernameSchema.safeParse("kid 1").success).toBe(false);
  });
});

describe("DisplayNameSchema", () => {
  it("trims and limits to 60 characters", () => {
    expect(DisplayNameSchema.parse("  Kid 1 ")).toBe("Kid 1");
    expect(DisplayNameSchema.safeParse("   ").success).toBe(false);
    expect(DisplayNameSchema.safeParse("x".repeat(61)).success).toBe(false);
  });
});

describe("role ids", () => {
  const base = { displayName: "Kid 1", username: "kid-1" };

  it("refuses no roles and repeated roles", () => {
    expect(CreateMemberRequestSchema.safeParse({ ...base, roleIds: [] }).success).toBe(false);
    expect(CreateMemberRequestSchema.safeParse({ ...base, roleIds: [ID_A, ID_A] }).success).toBe(false);
    expect(AssignRolesRequestSchema.safeParse({ roleIds: [] }).success).toBe(false);
    expect(AssignRolesRequestSchema.safeParse({ roleIds: [ID_A, ID_A] }).success).toBe(false);
  });

  it("accepts distinct roles and an optional email", () => {
    const parsed = CreateMemberRequestSchema.parse({ ...base, email: "a@b.co", roleIds: [ID_A, ID_B] });
    expect(parsed.roleIds).toEqual([ID_A, ID_B]);
  });
});

describe("SessionSchema", () => {
  it("is what GET /v1/me returns, without the role names", () => {
    const session = { memberId: ID_A, householdId: ID_B, displayName: "Kid 1", permissions: ["create:message@self"] };
    expect(SessionSchema.parse({ ...session, roleNames: ["kid"] })).toEqual(session);
  });
});
