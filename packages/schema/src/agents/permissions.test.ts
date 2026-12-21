import { describe, expect, it } from "vitest";
import { PERMISSIONS } from "../identity/permissions.js";
import { canCreateWith, canGrant, missingOwnerTwins, permissionsForNewAgent } from "./permissions.js";

describe("permissionsForNewAgent", () => {
  it("widens @self to @owner except posting", () => {
    expect(
      permissionsForNewAgent(["create:message@self", "read:calendar@self", "read:automation@household"]),
    ).toEqual(["create:message@self", "read:calendar@owner", "read:automation@household"]);
  });
});

describe("canGrant", () => {
  it("allows what the granter holds", () => {
    expect(canGrant(["create:automation@household"], "create:automation@household")).toBe(true);
  });
  it("refuses what it does not", () => {
    expect(canGrant(["create:message@self"], "create:automation@household")).toBe(false);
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
  it("finds none in the real catalog", () => {
    expect(missingOwnerTwins(Object.values(PERMISSIONS))).toEqual([]);
  });
});

describe("the shipped catalog", () => {
  it("has every @owner twin", () => {
    expect(missingOwnerTwins(Object.values(PERMISSIONS))).toEqual([]);
  });
});
