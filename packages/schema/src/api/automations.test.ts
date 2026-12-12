import { describe, expect, it } from "vitest";
import { SaveAutomationRequestSchema, SetAutomationEnabledRequestSchema } from "./automations.js";

describe("SaveAutomationRequestSchema", () => {
  it("trims the name and limits it to 100 characters", () => {
    expect(SaveAutomationRequestSchema.parse({ name: " Morning weather ", config: {} })).toEqual({ name: "Morning weather", config: {} });
    expect(SaveAutomationRequestSchema.safeParse({ name: "  ", config: {} }).success).toBe(false);
    expect(SaveAutomationRequestSchema.safeParse({ name: "x".repeat(101), config: {} }).success).toBe(false);
  });
});

describe("SetAutomationEnabledRequestSchema", () => {
  it("takes only true or false", () => {
    expect(SetAutomationEnabledRequestSchema.safeParse({ enabled: "yes" }).success).toBe(false);
    expect(SetAutomationEnabledRequestSchema.parse({ enabled: false })).toEqual({ enabled: false });
  });
});
