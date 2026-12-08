import { describe, expect, it } from "vitest";
import { PERMISSIONS, PERMISSION_DESCRIPTIONS } from "./permissions.js";
import { permissionsForRole, ROLE_PERMISSIONS, ROLES } from "./roles.js";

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

describe("PERMISSIONS", () => {
  it("has the initial catalog", () => {
    expect(PERMISSIONS).toEqual({
      CREATE_MESSAGE_SELF: "create:message@self",
      READ_AUTOMATION_HOUSEHOLD: "read:automation@household",
      CREATE_AUTOMATION_HOUSEHOLD: "create:automation@household",
    });
  });

  it("describes every permission", () => {
    for (const permission of allPermissions) {
      expect(PERMISSION_DESCRIPTIONS[permission].trim()).not.toBe("");
    }
  });
});
