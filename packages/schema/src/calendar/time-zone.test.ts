import { describe, expect, it } from "vitest";
import { isTimeZone, storedTimeZone, TimeZoneSchema } from "./time-zone.js";

describe("isTimeZone", () => {
  it.each(["America/Detroit", "UTC", "Asia/Kolkata"])("takes %s", (z) => expect(isTimeZone(z)).toBe(true));
  it.each(["", "Mars/Base", "+05:00"])("refuses %j", (z) => expect(isTimeZone(z)).toBe(false));
});

describe("TimeZoneSchema", () => {
  it("asks for a time zone when the name is not one", () => {
    const result = TimeZoneSchema.safeParse("Mars/Base");
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.message).toBe("Choose a time zone");
  });
});

describe("storedTimeZone", () => {
  it("reads a stored zone, and counts one this runtime doesn't know as none", () => {
    expect(storedTimeZone("America/Detroit")).toBe("America/Detroit");
    expect(storedTimeZone("Mars/Base")).toBeNull();
    expect(storedTimeZone("")).toBeNull();
    expect(storedTimeZone(null)).toBeNull();
  });
});
