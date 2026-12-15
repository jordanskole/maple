import { describe, expect, it } from "vitest";
import { addDays, LocalDateSchema, LocalDateTimeSchema, localToUtc, startOfLocalDay } from "./local-time.js";

describe("local dates and times", () => {
  it.each(["2026-12-14T18:30", "2028-02-29T00:00"])("takes %s", (v) =>
    expect(LocalDateTimeSchema.safeParse(v).success).toBe(true));
  it.each(["2026-02-30T10:00", "2026-12-14T24:00", "2026-12-14 18:30", "2026-12-14T18:30Z", "2026-12-14T18:30:00"])(
    "refuses %s",
    (v) => expect(LocalDateTimeSchema.safeParse(v).success).toBe(false),
  );
  it("takes a real date and refuses one that is not", () => {
    expect(LocalDateSchema.safeParse("2026-12-14").success).toBe(true);
    expect(LocalDateSchema.safeParse("2026-02-30").success).toBe(false);
  });
});

describe("localToUtc", () => {
  it.each([
    ["2026-03-07T09:00", "America/Detroit", "2026-03-07T14:00:00.000Z"], // the day before the spring change
    ["2026-03-08T09:00", "America/Detroit", "2026-03-08T13:00:00.000Z"], // same wall time, an hour earlier in UTC
    ["2026-11-01T01:30", "America/Detroit", "2026-11-01T05:30:00.000Z"], // happens twice: the first
    ["2026-11-01T09:00", "America/Detroit", "2026-11-01T14:00:00.000Z"],
    ["2026-12-14T18:30", "America/Los_Angeles", "2026-12-15T02:30:00.000Z"],
  ])("%s in %s is %s", (local, zone, utc) => expect(localToUtc(local, zone)?.toISOString()).toBe(utc));
  it("has no instant for a skipped time", () => expect(localToUtc("2026-03-08T02:30", "America/Detroit")).toBeNull());
});

describe("startOfLocalDay and addDays", () => {
  it("starts a day at midnight, or at 1:00 where the clock skips midnight", () => {
    expect(startOfLocalDay("2026-03-08", "America/Detroit").toISOString()).toBe("2026-03-08T05:00:00.000Z");
    expect(startOfLocalDay("2026-09-06", "America/Santiago").toISOString()).toBe("2026-09-06T04:00:00.000Z");
  });
  it("adds days across a month and a clock change", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2026-03-08", -1)).toBe("2026-03-07");
  });
});
