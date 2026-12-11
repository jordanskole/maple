import { describe, expect, it } from "vitest";
import { PERMISSIONS } from "../identity/permissions.js";
import { canGrant, missingOwnerTwins, permissionsForNewAgent } from "./permissions.js";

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

describe("missingOwnerTwins", () => {
  it("reports a self permission without an owner twin", () => {
    expect(missingOwnerTwins(["read:calendar@self"])).toEqual(["read:calendar@self"]);
  });
  it("finds none in the real catalog", () => {
    expect(missingOwnerTwins(Object.values(PERMISSIONS))).toEqual([]);
  });
});
