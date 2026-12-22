import { describe, expect, it } from "vitest";
import { PERMISSIONS } from "../identity/permissions.js";
import { STARTER_ROLES } from "../identity/roles.js";
import { canCreateWith, canGrant, missingOwnerTwins, permissionsForNewAgent } from "./permissions.js";

describe("permissionsForNewAgent", () => {
  it("widens @self to @owner except posting", () => {
    expect(
      permissionsForNewAgent(["create:message@self", "read:calendar@self", "read:automation@household"]),
    ).toEqual(["create:message@self", "read:calendar@owner", "read:automation@household"]);
  });

  describe("mail", () => {
    const parent = STARTER_ROLES.parent;
    const holdsMail = (permissions: readonly string[]) => permissions.some((p) => p.startsWith("read:mail@"));

    it("gives an agent created by a parent no mail permission, though the parent reads their own", () => {
      expect(parent).toContain("read:mail@self");
      expect(holdsMail(permissionsForNewAgent(parent))).toBe(false);
    });
    it("drops read:mail@self rather than widening or copying it", () => {
      expect(permissionsForNewAgent(["read:mail@self", "read:calendar@self"])).toEqual(["read:calendar@owner"]);
    });
    // The copy rule reads only the creator's permissions, so the owners never add mail:
    // these cases name the two the drop exists for.
    it("gives an agent that both parents will own no mail", () => {
      expect(holdsMail(permissionsForNewAgent(parent))).toBe(false);
      expect(canCreateWith(parent, ["read:mail@owner"])).toBe(false);
    });
    it("gives no mail to an agent a parent creates for someone else to own", () => {
      expect(canCreateWith(parent, ["read:mail@self"])).toBe(false);
      expect(canCreateWith(parent, ["read:mail@owner"])).toBe(false);
    });
    it("does not pass read:mail@owner from an agent to an agent it creates", () => {
      expect(permissionsForNewAgent(["read:mail@owner"])).toEqual([]);
      expect(canCreateWith(["read:mail@owner"], ["read:mail@owner"])).toBe(false);
      expect(canCreateWith(["read:mail@owner"], ["read:mail@self"])).toBe(false);
    });
  });
});

describe("canGrant", () => {
  it("allows what the granter holds", () => {
    expect(canGrant(["create:automation@household"], "create:automation@household")).toBe(true);
  });
  it("refuses what it does not", () => {
    expect(canGrant(["create:message@self"], "create:automation@household")).toBe(false);
  });
  it("refuses mail to an agent, even from someone who holds it", () => {
    expect(canGrant(["read:mail@self"], "read:mail@self")).toBe(false);
    expect(canGrant(["read:mail@owner"], "read:mail@owner")).toBe(false);
  });
});

describe("creating versus granting", () => {
  const selfOnly = ["read:automation@self"];

  it("lets a member holding only @self create an agent with the @owner twin", () => {
    expect(canCreateWith(selfOnly, ["read:automation@owner"])).toBe(true);
  });
  it("does not let the same member grant the @owner twin to an existing agent", () => {
    expect(canGrant(selfOnly, "read:automation@owner")).toBe(false);
  });
  it("refuses a create beyond the copy rule", () => {
    expect(canCreateWith(selfOnly, ["read:automation@household"])).toBe(false);
    expect(canCreateWith(["create:message@self"], ["create:message@owner"])).toBe(false);
  });
});

describe("missingOwnerTwins", () => {
  it("reports a self permission without an owner twin", () => {
    expect(missingOwnerTwins(["read:calendar@self"])).toEqual(["read:calendar@self"]);
  });
  it("finds none in the real catalog, where mail keeps its @owner twin for an explicit grant", () => {
    expect(missingOwnerTwins(Object.values(PERMISSIONS))).toEqual([]);
  });
});
