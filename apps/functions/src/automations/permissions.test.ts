import type { ActionDef } from "@maple/schema";
import { describe, expect, it } from "vitest";
import { assertMayUse } from "./automations.js";

const action = (type: string, permission: ActionDef["permission"]) => [type, { type, permission } as ActionDef] as const;
const registry = new Map([action("noteIt", "create:automation@household"), action("addPerson", "create:member@household")]);
const config = (type: string) => ({ trigger: { eventType: "A.B.C" }, actions: [{ order: 0, action: { type } }] });
const caller = { permissions: ["create:automation@household"] };

describe("assertMayUse", () => {
  it("refuses an action whose own permission the author lacks", () => {
    expect(() => assertMayUse(caller as never, config("noteIt"), registry)).not.toThrow();
    expect(() => assertMayUse(caller as never, config("addPerson"), registry)).toThrow("do not have permission");
  });
});
