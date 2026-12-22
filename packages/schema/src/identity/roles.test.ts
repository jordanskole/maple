import { describe, expect, it } from "vitest";
import { PERMISSIONS, PERMISSION_DESCRIPTIONS } from "./permissions.js";
import { effectivePermissions, STARTER_ROLES } from "./roles.js";

const allPermissions = Object.values(PERMISSIONS);

describe("starter roles", () => {
  it("unions permissions across roles without repeats", () => {
    expect(effectivePermissions([{ permissions: ["a:b", "c:d"] }, { permissions: ["c:d"] }])).toEqual(["a:b", "c:d"]);
  });

  it("gives the parent starter role every permission except the agents' @owner ones, and the kid chat and the calendar to read", () => {
    expect([...STARTER_ROLES.parent].sort()).toEqual(allPermissions.filter((p) => !p.endsWith("@owner")).sort());
    expect(STARTER_ROLES.kid).toEqual(["create:message@self", "read:calendar@household"]);
  });

  it("gives the parent mail to read for themselves, never the agents' @owner twin", () => {
    expect(STARTER_ROLES.parent).toContain("read:mail@self");
    expect(STARTER_ROLES.parent).not.toContain("read:mail@owner");
  });

  it("describes the mail permissions", () => {
    expect(PERMISSION_DESCRIPTIONS["read:mail@self"]).toBe("Connect your own mailbox, and use it in automations.");
    expect(PERMISSION_DESCRIPTIONS["read:mail@owner"]).toBe("For an agent with one owner: read that owner's connected mailboxes.");
  });

  it("never lets a kid read mail", () => {
    expect(STARTER_ROLES.kid).not.toContain("read:mail@self");
  });

  it("lets a parent change the household's settings", () => {
    expect(STARTER_ROLES.parent).toContain("update:household@household");
    expect(PERMISSION_DESCRIPTIONS["update:household@household"]).toBe("Change the household's settings, such as its time zone.");
  });

  it("lets a parent see, register and remove apps, and gives a kid none of that", () => {
    expect(STARTER_ROLES.parent).toEqual(expect.arrayContaining(["read:app@household", "create:app@household", "remove:app@household"]));
    expect(PERMISSION_DESCRIPTIONS["read:app@household"]).toBe("See the apps registered in the household.");
    expect(PERMISSION_DESCRIPTIONS["create:app@household"]).toBe("Register an app.");
    expect(PERMISSION_DESCRIPTIONS["remove:app@household"]).toBe("Remove an app for everyone.");
    expect(STARTER_ROLES.kid).toEqual(["create:message@self", "read:calendar@household"]);
  });

  it("lets a kid see the calendar but not change it", () => {
    expect(STARTER_ROLES.kid).toContain("read:calendar@household");
    expect(STARTER_ROLES.kid).not.toContain("update:calendar@household");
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
      READ_CALENDAR_HOUSEHOLD: "read:calendar@household",
      UPDATE_CALENDAR_HOUSEHOLD: "update:calendar@household",
      UPDATE_HOUSEHOLD_HOUSEHOLD: "update:household@household",
      READ_APP_HOUSEHOLD: "read:app@household",
      CREATE_APP_HOUSEHOLD: "create:app@household",
      REMOVE_APP_HOUSEHOLD: "remove:app@household",
      READ_MAIL_SELF: "read:mail@self",
      READ_MAIL_OWNER: "read:mail@owner",
    });
  });

  it("describes every permission", () => {
    for (const permission of allPermissions) {
      expect(PERMISSION_DESCRIPTIONS[permission].trim()).not.toBe("");
    }
  });
});
