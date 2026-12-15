import { describe, expect, it } from "vitest";
import { PLACEHOLDER_MEMBERS } from "../identity/fixtures.js";
import {
  AppointmentContentSchema,
  CalendarEventSchema,
  SchoolEventExtSchema,
  TimingSchema,
  type AppointmentContent,
} from "./event.js";

const zone = "America/Detroit";
const kid = PLACEHOLDER_MEMBERS.find((m) => m.starterRole === "kid")!;
const timed = { kind: "timed", start: "2026-12-18T18:00", end: "2026-12-18T19:30", timeZone: zone } as const;
const concert: AppointmentContent = {
  title: "Winter concert",
  description: null,
  location: null,
  url: "https://school.example/concert",
  timing: timed,
  status: "confirmed",
  memberIds: [kid.id],
  extensions: { school: { kind: "event", parentAttendance: "required" } },
};

describe("timing", () => {
  it.each([
    { kind: "allDay", start: "2026-11-26", endInclusive: "2026-11-27" },
    { kind: "allDay", start: "2026-11-26", endInclusive: "2026-11-26" },
    timed,
    { ...timed, end: null },
    { ...timed, start: "2026-12-18T20:00", end: "2026-12-19T09:00" }, // an overnight field trip
    { ...timed, start: "2026-11-01T01:30", end: "2026-11-01T01:45" }, // the clock repeats this hour: the first one
    { kind: "timeTbd", date: "2026-12-18", timeZone: zone },
  ])("takes %j", (t) => expect(TimingSchema.parse(t)).toEqual(t));

  it.each([
    { kind: "allDay", start: "2026-11-27", endInclusive: "2026-11-26" },
    { kind: "allDay", start: "2026-11-26T09:00", endInclusive: "2026-11-26" },
    { kind: "allDay", start: "2026-11-26", endInclusive: "2026-11-26", timeZone: zone }, // a mix of two kinds
    { ...timed, end: timed.start },
    { ...timed, timeZone: "Mars/Base" },
    { ...timed, start: "2026-03-08T02:30", end: null }, // skipped by the clock change
    { ...timed, start: "2026-03-08T01:00", end: "2026-03-08T02:30" },
    { ...timed, start: "2026-12-18T18:30:00" }, // seconds
    { ...timed, start: "2026-12-18T18:30Z" }, // a UTC time, not a wall-clock one
    { ...timed, end: "2026-12-18T19:30:00" },
    { kind: "timeTbd", date: "2026-12-18", timeZone: "Mars/Base" },
  ])("refuses %j", (t) => expect(TimingSchema.safeParse(t).success).toBe(false));

  it("says the clock skips a time, on the field that has it", () => {
    const result = TimingSchema.safeParse({ ...timed, start: "2026-03-08T01:00", end: "2026-03-08T02:30" });
    expect(result.error?.issues).toEqual([
      expect.objectContaining({ path: ["end"], message: "The clock skips this time that day" }),
    ]);
  });
});

describe("an appointment", () => {
  it("takes a whole appointment, and one with its id and version", () => {
    expect(AppointmentContentSchema.parse(concert)).toEqual(concert);
    const stored = { ...concert, id: "01a252f3-3500-7000-8000-000000000001", version: 1 };
    expect(CalendarEventSchema.parse(stored)).toEqual(stored);
  });
  it.each(["javascript:alert(1)", "not a link"])("refuses the link %s", (url) =>
    expect(AppointmentContentSchema.safeParse({ ...concert, url }).success).toBe(false));
  it.each([
    ["title", "x".repeat(201)],
    ["location", "x".repeat(501)],
    ["description", "x".repeat(10_001)],
  ])("refuses a %s that is too long", (field, value) =>
    expect(AppointmentContentSchema.safeParse({ ...concert, [field]: value }).success).toBe(false));
  it("takes text at the longest allowed", () =>
    expect(AppointmentContentSchema.safeParse({
      ...concert, title: "x".repeat(200), location: "x".repeat(500), description: "x".repeat(10_000),
    }).success).toBe(true));
  it("refuses a blank title", () =>
    expect(AppointmentContentSchema.safeParse({ ...concert, title: "  " }).success).toBe(false));
  it("trims the title", () =>
    expect(AppointmentContentSchema.parse({ ...concert, title: " Winter concert " }).title).toBe("Winter concert"));
  it("leaves no-school days to day facts", () =>
    expect(SchoolEventExtSchema.safeParse({ kind: "no_school", parentAttendance: "none" }).success).toBe(false));
});
