import { describe, expect, it } from "vitest";
import { RedirectUrlSchema, RegisterAppRequestSchema } from "./apps.js";

describe("RedirectUrlSchema", () => {
  it.each(["https://a.example/cb", "http://localhost:8976/cb", "http://127.0.0.1:1/cb", "http://[::1]:1/cb"])("accepts %s", (url) => {
    expect(RedirectUrlSchema.safeParse(url).success).toBe(true);
  });

  it.each([
    "http://a.example/cb",
    "http://localhost.evil.example/cb",
    "https://a.example/cb#x",
    "https://a.example/cb#",
    "https://u:p@a.example/cb",
    "myapp://cb",
    "javascript:alert(1)",
    "/cb",
    "",
  ])("refuses %s", (url) => {
    expect(RedirectUrlSchema.safeParse(url).success).toBe(false);
  });

  it("keeps a redirect URL exactly as typed", () => {
    expect(RedirectUrlSchema.parse("https://A.example")).toBe("https://A.example");
  });

  it("refuses one over 1024 characters", () => {
    expect(RedirectUrlSchema.safeParse(`https://a.example/${"x".repeat(1024)}`).success).toBe(false);
  });
});

describe("RegisterAppRequestSchema", () => {
  const valid = { name: "  Cal  ", redirectUrls: ["https://a.example/cb"], scopes: ["read:calendar@household"] };

  it("trims the name", () => {
    expect(RegisterAppRequestSchema.parse(valid).name).toBe("Cal");
  });

  it("refuses no scopes, repeated scopes, and a scope apps may not have", () => {
    expect(RegisterAppRequestSchema.safeParse({ ...valid, scopes: [] }).success).toBe(false);
    expect(
      RegisterAppRequestSchema.safeParse({ ...valid, scopes: ["read:calendar@household", "read:calendar@household"] }).success,
    ).toBe(false);
    expect(RegisterAppRequestSchema.safeParse({ ...valid, scopes: ["remove:member@household"] }).success).toBe(false);
  });

  it("refuses a bad name, no redirect URLs, repeated ones, and more than ten", () => {
    expect(RegisterAppRequestSchema.safeParse({ ...valid, name: "   " }).success).toBe(false);
    expect(RegisterAppRequestSchema.safeParse({ ...valid, name: "x".repeat(81) }).success).toBe(false);
    expect(RegisterAppRequestSchema.safeParse({ ...valid, redirectUrls: [] }).success).toBe(false);
    expect(
      RegisterAppRequestSchema.safeParse({ ...valid, redirectUrls: ["https://a.example/cb", "https://a.example/cb"] }).success,
    ).toBe(false);
    const eleven = Array.from({ length: 11 }, (_, i) => `https://a.example/${i}`);
    expect(RegisterAppRequestSchema.safeParse({ ...valid, redirectUrls: eleven }).success).toBe(false);
  });
});
