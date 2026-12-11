import { describe, expect, it } from "vitest";
import { hasPermission, isScopeAllowed, parsePermission, SCOPE_HIERARCHY } from "./scopes.js";

describe("SCOPE_HIERARCHY", () => {
  it("orders scopes from lowest to highest", () => {
    expect(SCOPE_HIERARCHY).toEqual(["self", "owner", "kids", "household"]);
  });
});

describe("parsePermission", () => {
  it("splits a scoped permission into base and scope", () => {
    expect(parsePermission("read:automation@household")).toEqual({
      base: "read:automation",
      scope: "household",
    });
  });

  it("parses the owner scope", () => {
    expect(parsePermission("read:calendar@owner")).toEqual({
      base: "read:calendar",
      scope: "owner",
    });
  });

  it("returns a null scope for an unscoped permission", () => {
    expect(parsePermission("create:message")).toEqual({ base: "create:message", scope: null });
  });

  it("treats an unknown scope suffix as part of the base", () => {
    expect(parsePermission("read:room@nowhere")).toEqual({ base: "read:room@nowhere", scope: null });
  });
});

describe("isScopeAllowed", () => {
  it("lets a higher scope satisfy a lower one", () => {
    expect(isScopeAllowed("household", "kids")).toBe(true);
    expect(isScopeAllowed("kids", "self")).toBe(true);
  });

  it("does not let a lower scope satisfy a higher one", () => {
    expect(isScopeAllowed("self", "kids")).toBe(false);
  });
});

describe("hasPermission", () => {
  it("grants a lower-scoped requirement from a higher-scoped grant", () => {
    expect(hasPermission(["read:automation@household"], "read:automation@self")).toBe(true);
  });

  it("refuses a higher-scoped requirement from a lower-scoped grant", () => {
    expect(hasPermission(["read:automation@kids"], "read:automation@household")).toBe(false);
  });

  it("lets an owner grant satisfy a self requirement", () => {
    expect(hasPermission(["read:calendar@owner"], "read:calendar@self")).toBe(true);
  });

  it("refuses a kids requirement from an owner grant", () => {
    expect(hasPermission(["read:calendar@owner"], "read:calendar@kids")).toBe(false);
  });

  it("lets a kids grant satisfy an owner requirement", () => {
    expect(hasPermission(["read:calendar@kids"], "read:calendar@owner")).toBe(true);
  });

  it("refuses a different base permission", () => {
    expect(hasPermission(["read:automation@household"], "create:automation@self")).toBe(false);
  });

  it("matches unscoped permissions exactly", () => {
    expect(hasPermission(["create:dashboard"], "create:dashboard")).toBe(true);
    expect(hasPermission(["create:dashboard@household"], "create:dashboard")).toBe(false);
  });

  it("returns false and never throws for malformed strings", () => {
    for (const bad of ["", "read", "read:room@nowhere", "@household"]) {
      expect(hasPermission(["read:automation@household"], bad)).toBe(false);
      expect(() => hasPermission([bad], "read:automation@self")).not.toThrow();
      expect(hasPermission([bad], "read:automation@self")).toBe(false);
    }
  });
});
