import type { AgendaEntry } from "@maple/calendar";
import type { Appointment, Timing } from "@maple/schema";
import { describe, expect, it } from "vitest";
import { formatDayHeading, formatEntryTime, timeZoneOptions } from "./format";

const DETROIT = "America/Detroit";
const entry = (timing: Timing, changes: Partial<AgendaEntry> = {}): AgendaEntry => {
  const appointment: Appointment = {
    id: "0190a000-0000-7000-8000-0000000000c1",
    version: 1,
    title: "Something",
    description: null,
    location: null,
    url: null,
    timing,
    status: "confirmed",
    memberIds: [],
    extensions: {},
  };
  return { appointment, part: null, continues: false, ...changes };
};

describe("formatEntryTime", () => {
  it("says All day", () =>
    expect(formatEntryTime(entry({ kind: "allDay", start: "2026-12-18", endInclusive: "2026-12-18" }), DETROIT)).toBe("All day"));

  it("numbers the days of a multi-day one", () =>
    expect(
      formatEntryTime(entry({ kind: "allDay", start: "2026-12-17", endInclusive: "2026-12-19" }, { part: { day: 2, of: 3 } }), DETROIT),
    ).toBe("All day (2 of 3)"));

  it("says Time TBD", () =>
    expect(formatEntryTime(entry({ kind: "timeTbd", date: "2026-12-18", timeZone: DETROIT }), DETROIT)).toBe("Time TBD"));

  it("gives a time on the household's clock", () =>
    expect(formatEntryTime(entry({ kind: "timed", start: "2026-12-18T15:30", end: null, timeZone: DETROIT }), DETROIT)).toBe("3:30 PM"));

  it("names another zone's city, with the time on the household's clock", () =>
    expect(formatEntryTime(entry({ kind: "timed", start: "2026-12-18T14:00", end: null, timeZone: "America/Chicago" }), DETROIT)).toBe(
      "3:00 PM (Chicago)",
    ));

  it("spaces a city's name", () =>
    expect(formatEntryTime(entry({ kind: "timed", start: "2026-12-18T12:00", end: null, timeZone: "America/Los_Angeles" }), DETROIT)).toBe(
      "3:00 PM (Los Angeles)",
    ));

  it("says Continues on a later day", () =>
    expect(
      formatEntryTime(
        entry({ kind: "timed", start: "2026-12-18T19:00", end: "2026-12-19T10:00", timeZone: DETROIT }, { continues: true }),
        DETROIT,
      ),
    ).toBe("Continues"));
});

describe("formatDayHeading", () => {
  it("marks today", () => expect(formatDayHeading("2026-12-15", "2026-12-15")).toBe("Today · Tue Dec 15"));
  it("names another day", () => expect(formatDayHeading("2026-12-16", "2026-12-15")).toBe("Wed Dec 16"));
});

describe("timeZoneOptions", () => {
  it("lists the browser's zones, worded with spaces", () => {
    expect(timeZoneOptions("America/Detroit")).toContainEqual({ value: "America/Los_Angeles", label: "America/Los Angeles" });
  });

  it("puts a zone the browser doesn't list first, so the one in use is still a choice", () => {
    expect(timeZoneOptions("Mars/Olympus")[0]).toEqual({ value: "Mars/Olympus", label: "Mars/Olympus" });
  });
});
