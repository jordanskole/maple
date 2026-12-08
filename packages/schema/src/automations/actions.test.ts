import { describe, expect, it } from "vitest";
import { z } from "zod";
import { actionRegistry, createActionRegistry, defineAction } from "./actions.js";

const params = z.object({});

describe("createActionRegistry", () => {
  it("throws on a duplicate action type", () => {
    const a = defineAction({ type: "noteIt", description: "a", params, permission: "create:automation@household" });
    const b = defineAction({ type: "noteIt", description: "b", params, permission: "create:automation@household" });
    expect(() => createActionRegistry([a, b])).toThrow(/noteIt/);
  });

  it("throws on a type that is not lowerCamelCase", () => {
    const bad = defineAction({ type: "SendEmail", description: "x", params, permission: "create:automation@household" });
    expect(() => createActionRegistry([bad])).toThrow(/SendEmail/);
  });

  it("ships empty", () => {
    expect(actionRegistry.size).toBe(0);
  });
});
