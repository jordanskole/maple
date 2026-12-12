import { STARTER_ROLES, type HouseholdRole, type Session, type TeamMember } from "@maple/schema";
import { describe, expect, it } from "vitest";
import { memberActions } from "./memberActions";

const ME = "0190a000-0000-7000-8000-000000000001";
const parent: HouseholdRole = { id: "0190a000-0000-7000-8000-0000000000a1", name: "parent", permissions: [...STARTER_ROLES.parent] };
const kid: HouseholdRole = { id: "0190a000-0000-7000-8000-0000000000a2", name: "kid", permissions: [...STARTER_ROLES.kid] };

const session = (permissions: readonly string[] = parent.permissions): Session => ({
  memberId: ME,
  householdId: "0190a000-0000-7000-8000-0000000000ff",
  displayName: "Parent A",
  permissions: [...permissions],
});

const member = (changes: Partial<TeamMember> = {}): TeamMember => ({
  id: "0190a000-0000-7000-8000-000000000002",
  displayName: "Kid 1",
  roles: [kid],
  account: { username: "kid-1" },
  removedAt: null,
  ...changes,
});

describe("memberActions", () => {
  it("offers a parent every action on a kid with a sign-in", () => {
    expect(memberActions(session(), member())).toEqual(["rename", "set-username", "assign-roles", "reset-password", "remove"]);
  });

  it("offers only rename and set-username on yourself", () => {
    expect(memberActions(session(), member({ id: ME, roles: [parent] }))).toEqual(["rename", "set-username"]);
  });

  it("offers only set-up-sign-in, rename, assign-roles and remove when there is no sign-in", () => {
    expect(memberActions(session(), member({ account: null }))).toEqual(["set-up-sign-in", "rename", "assign-roles", "remove"]);
  });

  it("offers no password reset for a sign-in without a username, which the API refuses", () => {
    expect(memberActions(session(), member({ account: { username: null } }))).toEqual(["rename", "set-username", "assign-roles", "remove"]);
  });

  it("offers only restore for a removed person", () => {
    expect(memberActions(session(), member({ removedAt: "2026-12-11T00:00:00.000Z" }))).toEqual(["restore"]);
  });

  it("offers nothing on someone who holds more than you", () => {
    const managerOfKids = session(["update:member@household", "remove:member@household", "create:member@household", "assign:role@household"]);
    expect(memberActions(managerOfKids, member({ roles: [parent] }))).toEqual([]);
  });

  it("offers only what your permissions allow", () => {
    const kidActions = (...permissions: string[]) => memberActions(session([...kid.permissions, ...permissions]), member());
    expect(kidActions()).toEqual([]);
    expect(kidActions("read:member@household")).toEqual([]);
    expect(kidActions("update:member@household")).toEqual(["rename", "set-username", "reset-password"]);
    expect(kidActions("assign:role@household")).toEqual(["assign-roles"]);
    expect(kidActions("remove:member@household")).toEqual(["remove"]);
  });
});
