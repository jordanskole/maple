import { describe, expect, it } from "vitest";
import { timingDates, toUtcRange } from "./range.js";

describe("toUtcRange", () => {
  it("covers a whole day, 23 hours long on the spring change", () =>
    expect(toUtcRange({ kind: "allDay", start: "2026-03-08", endInclusive: "2026-03-08" }, "America/Detroit")).toEqual({
      start: new Date("2026-03-08T05:00:00Z"),
      end: new Date("2026-03-09T04:00:00Z"),
    }));
  it("uses the event's own zone, not the household's", () =>
    expect(
      toUtcRange({ kind: "timed", start: "2026-12-14T18:30", end: null, timeZone: "America/Los_Angeles" }, "America/Detroit"),
    ).toEqual({ start: new Date("2026-12-15T02:30:00Z"), end: new Date("2026-12-15T02:30:00Z") }));
  it("runs a timed event to its end", () =>
    expect(
      toUtcRange({ kind: "timed", start: "2026-12-18T18:00", end: "2026-12-18T19:30", timeZone: "America/Detroit" }, "UTC"),
    ).toEqual({ start: new Date("2026-12-18T23:00:00Z"), end: new Date("2026-12-19T00:30:00Z") }));
  it("places a stored time the clock skips after the jump, instead of failing", () =>
    expect(
      toUtcRange({ kind: "timed", start: "2026-03-08T02:30", end: null, timeZone: "America/Detroit" }, "UTC").start,
    ).toEqual(new Date("2026-03-08T07:30:00Z")));
  it("never ends before it starts when a stored skipped start moves past its end", () => {
    const range = toUtcRange({ kind: "timed", start: "2026-03-08T02:30", end: "2026-03-08T03:00", timeZone: "America/Detroit" }, "UTC");
    expect(range).toEqual({ start: new Date("2026-03-08T07:30:00Z"), end: new Date("2026-03-08T07:30:00Z") });
  });
  it("covers the whole day when the time is not known yet, in the event's zone", () =>
    expect(toUtcRange({ kind: "timeTbd", date: "2026-12-18", timeZone: "America/Detroit" }, "UTC")).toEqual({
      start: new Date("2026-12-18T05:00:00Z"),
      end: new Date("2026-12-19T05:00:00Z"),
    }));
});

describe("timingDates", () => {
  const dates = (start: string, end: string | null) => timingDates({ kind: "timed", start, end, timeZone: "America/Detroit" });
  it("ends on the last day it touches", () => {
    expect(dates("2026-12-18T20:00", "2026-12-19T09:00")).toEqual({ start: "2026-12-18", end: "2026-12-19" });
    expect(dates("2026-12-18T20:00", "2026-12-19T00:00")).toEqual({ start: "2026-12-18", end: "2026-12-18" });
    expect(dates("2026-12-18T20:00", null)).toEqual({ start: "2026-12-18", end: "2026-12-18" });
  });
  it("covers every day of an all-day event, and the one day of a time TBD", () => {
    expect(timingDates({ kind: "allDay", start: "2026-12-22", endInclusive: "2027-01-02" })).toEqual({
      start: "2026-12-22",
      end: "2027-01-02",
    });
    expect(timingDates({ kind: "timeTbd", date: "2026-12-18", timeZone: "America/Detroit" })).toEqual({
      start: "2026-12-18",
      end: "2026-12-18",
    });
  });
});
