import { describe, expect, it } from "vitest";
import { PERMISSIONS, PERMISSION_DESCRIPTIONS } from "./permissions.js";
import { effectivePermissions, permissionsForRole, ROLE_PERMISSIONS, ROLES, STARTER_ROLES } from "./roles.js";

const allPermissions = Object.values(PERMISSIONS);

describe("roles", () => {
  it("gives a parent every catalog permission", () => {
    expect([...permissionsForRole("parent")].sort()).toEqual([...allPermissions].sort());
  });

  it("gives a kid only create:message@self", () => {
    expect(permissionsForRole("kid")).toEqual(["create:message@self"]);
  });

  it("only uses permissions from the catalog", () => {
    for (const role of ROLES) {
      for (const permission of ROLE_PERMISSIONS[role]) {
        expect(allPermissions).toContain(permission);
      }
    }
  });
});

describe("starter roles", () => {
  it("unions permissions across roles without repeats", () => {
    expect(effectivePermissions([{ permissions: ["a:b", "c:d"] }, { permissions: ["c:d"] }])).toEqual(["a:b", "c:d"]);
  });

  it("gives the parent starter role the whole catalog and the kid only create:message@self", () => {
    expect([...STARTER_ROLES.parent].sort()).toEqual([...allPermissions].sort());
    expect(STARTER_ROLES.kid).toEqual(["create:message@self"]);
  });
});

describe("PERMISSIONS", () => {
  it("has the initial catalog", () => {
    expect(PERMISSIONS).toEqual({
      CREATE_MESSAGE_SELF: "create:message@self",
      READ_AUTOMATION_HOUSEHOLD: "read:automation@household",
      CREATE_AUTOMATION_HOUSEHOLD: "create:automation@household",
      READ_MEMBER_HOUSEHOLD: "read:member@household",
      CREATE_MEMBER_HOUSEHOLD: "create:member@household",
      UPDATE_MEMBER_HOUSEHOLD: "update:member@household",
      REMOVE_MEMBER_HOUSEHOLD: "remove:member@household",
      ASSIGN_ROLE_HOUSEHOLD: "assign:role@household",
    });
  });

  it("describes every permission", () => {
    for (const permission of allPermissions) {
      expect(PERMISSION_DESCRIPTIONS[permission].trim()).not.toBe("");
    }
  });
});
