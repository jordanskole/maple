import { describe, expect, it } from "vitest";
import {
  addDays,
  localDate,
  LocalDateSchema,
  LocalDateTimeSchema,
  LocalTimeSchema,
  localToUtc,
  resolveLocalTime,
  startOfLocalDay,
} from "./local-time.js";

describe("local dates and times", () => {
  it.each(["2026-12-14T18:30", "2028-02-29T00:00"])("takes %s", (v) =>
    expect(LocalDateTimeSchema.safeParse(v).success).toBe(true));
  it.each(["2026-02-30T10:00", "2026-12-14T24:00", "2026-12-14 18:30", "2026-12-14T18:30Z", "2026-12-14T18:30:00", "0099-12-31T10:00"])(
    "refuses %s",
    (v) => expect(LocalDateTimeSchema.safeParse(v).success).toBe(false),
  );
  it("takes a real date and refuses one that is not", () => {
    expect(LocalDateSchema.safeParse("2026-12-14").success).toBe(true);
    expect(LocalDateSchema.safeParse("2026-02-30").success).toBe(false);
  });
  it("refuses a year before 1900, which the clock arithmetic can't place", () =>
    expect(LocalDateSchema.safeParse("0050-01-01").success).toBe(false));
  it("takes a time of day and refuses one that is not", () => {
    expect(LocalTimeSchema.safeParse("07:30").success).toBe(true);
    expect(LocalTimeSchema.safeParse("24:00").error?.issues[0]?.message).toBe("Choose a time");
  });
});

describe("localToUtc", () => {
  it.each([
    ["2026-03-07T09:00", "America/Detroit", "2026-03-07T14:00:00.000Z"], // the day before the spring change
    ["2026-03-08T09:00", "America/Detroit", "2026-03-08T13:00:00.000Z"], // same wall time, an hour earlier in UTC
    ["2026-11-01T01:30", "America/Detroit", "2026-11-01T05:30:00.000Z"], // happens twice: the first
    ["2026-11-01T09:00", "America/Detroit", "2026-11-01T14:00:00.000Z"],
    ["2026-12-14T18:30", "America/Los_Angeles", "2026-12-15T02:30:00.000Z"],
    ["2026-04-05T01:45", "Australia/Lord_Howe", "2026-04-04T14:45:00.000Z"], // a half-hour change, repeated: the first
    ["2026-12-18T12:00", "Pacific/Chatham", "2026-12-17T22:15:00.000Z"], // a +13:45 offset
  ])("%s in %s is %s", (local, zone, utc) => expect(localToUtc(local, zone)?.toISOString()).toBe(utc));
  it.each([
    ["2026-03-08T02:30", "America/Detroit"],
    ["2026-10-04T02:15", "Australia/Lord_Howe"], // the clock goes from 2:00 to 2:30
  ])("has no instant for %s in %s, which is skipped", (local, zone) => expect(localToUtc(local, zone)).toBeNull());
  it("moves a skipped time forward by the length of the jump when it has to place it", () => {
    expect(resolveLocalTime("2026-03-08T02:30", "America/Detroit").toISOString()).toBe("2026-03-08T07:30:00.000Z");
    expect(resolveLocalTime("2026-03-08T09:00", "America/Detroit").toISOString()).toBe("2026-03-08T13:00:00.000Z");
  });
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

describe("localDate", () => {
  it("reads an instant's date on the household's clock", () => {
    const instant = new Date("2026-12-19T03:30:00Z"); // 10:30 PM on the 18th in Detroit
    expect(localDate(instant, "America/Detroit")).toBe("2026-12-18");
    expect(localDate(instant, "Europe/London")).toBe("2026-12-19");
  });
});
