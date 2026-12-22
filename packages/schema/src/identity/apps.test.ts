import { describe, expect, it } from "vitest";
import { APP_SCOPES, appPermissions } from "./apps.js";

const both = ["read:calendar@household", "update:calendar@household"];

describe("appPermissions", () => {
  it("gives an app only what its scopes and the person both allow", () => {
    expect(appPermissions(both, ["read:calendar@household"])).toEqual(["read:calendar@household"]);
    expect(appPermissions(["read:calendar@household"], both)).toEqual(["read:calendar@household"]);
    expect(appPermissions(both, [])).toEqual([]);
  });

  it("ignores a stored scope that apps may not have", () => {
    expect(appPermissions(["remove:member@household"], ["remove:member@household"])).toEqual([]);
  });

  it("never lets apps manage people, roles, apps or the household", () => {
    for (const scope of APP_SCOPES) expect(scope).not.toMatch(/:(member|role|app|household|mail)@/);
  });
});
