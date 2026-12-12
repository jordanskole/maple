import { describe, expect, it } from "vitest";
import { generatePassword } from "./cognito-accounts.js";

describe("generatePassword", () => {
  it("meets Cognito's default policy: 8 characters with upper, lower, digit and symbol", () => {
    for (let i = 0; i < 50; i++) {
      const password = generatePassword();
      expect(password.length).toBeGreaterThanOrEqual(8);
      for (const kind of [/[A-Z]/, /[a-z]/, /[0-9]/, /[-_]/]) expect(password).toMatch(kind);
    }
  });

  it("is different every time", () => {
    expect(new Set(Array.from({ length: 50 }, generatePassword)).size).toBe(50);
  });
});
