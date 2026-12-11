import { describe, expect, it } from "vitest";
import { canAssign, checkManage, type ManageAction } from "./managing.js";
import { STARTER_ROLES } from "./roles.js";

const PARENT = [...STARTER_ROLES.parent];
const KID = [...STARTER_ROLES.kid];

const ACTIONS: ManageAction[] = [
  "rename",
  "set-username",
  "assign-roles",
  "reset-password",
  "remove",
  "restore",
  "set-up-sign-in",
];

describe("checkManage", () => {
  it("lets a parent manage a kid and the other parent", () => {
    for (const target of [KID, PARENT]) {
      for (const action of ACTIONS) {
        expect(
          checkManage({ callerId: "a", callerPermissions: PARENT, targetId: "b", targetPermissions: target, action }),
        ).toEqual({ ok: true });
      }
    }
  });

  it("blocks remove, assign-roles and reset-password on yourself", () => {
    for (const action of ["remove", "assign-roles", "reset-password"] as const) {
      expect(
        checkManage({ callerId: "a", callerPermissions: PARENT, targetId: "a", targetPermissions: PARENT, action }),
      ).toEqual({ ok: false, reason: "self" });
    }
  });

  it("allows rename and set-username on yourself", () => {
    for (const action of ["rename", "set-username"] as const) {
      expect(
        checkManage({ callerId: "a", callerPermissions: PARENT, targetId: "a", targetPermissions: PARENT, action }),
      ).toEqual({ ok: true });
    }
  });

  it("blocks managing someone who holds a permission you lack", () => {
    expect(
      checkManage({
        callerId: "a",
        callerPermissions: ["update:member@household"],
        targetId: "b",
        targetPermissions: PARENT,
        action: "rename",
      }),
    ).toEqual({ ok: false, reason: "target-holds-more" });
  });

  it("blocks adding a role with a permission you lack", () => {
    expect(
      checkManage({
        callerId: "a",
        callerPermissions: [...KID, "assign:role@household"],
        targetId: "b",
        targetPermissions: KID,
        action: "assign-roles",
        addedRoles: [{ permissions: PARENT }],
      }),
    ).toEqual({ ok: false, reason: "grant-not-held" });
  });
});

describe("canAssign", () => {
  it("counts a higher scope as holding a lower one", () => {
    expect(canAssign(["read:x@household"], [{ permissions: ["read:x@self"] }])).toBe(true);
  });

  it("refuses a lower scope for a higher one", () => {
    expect(canAssign(["read:x@self"], [{ permissions: ["read:x@household"] }])).toBe(false);
  });
});
