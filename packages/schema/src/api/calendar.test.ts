import { describe, expect, it } from "vitest";
import {
  AppointmentListReadSchema,
  AppointmentResponseSchema,
  AppointmentListResponseSchema,
  ChangeAppointmentRequestSchema,
  ListAppointmentsQuerySchema,
  MAX_LIST_DAYS,
} from "./calendar.js";

const KID = "0190a000-0000-7000-8000-0000000000b1";
const APPOINTMENT = "0190a000-0000-7000-8000-0000000000c1";

const validContent = {
  title: "Dentist",
  description: null,
  location: null,
  url: null,
  timing: { kind: "timed", start: "2026-12-18T15:30", end: null, timeZone: "America/Detroit" },
  status: "confirmed",
  memberIds: [KID],
  extensions: {},
} as const;

describe("ListAppointmentsQuerySchema", () => {
  it("refuses a range that ends before it starts", () => {
    const result = ListAppointmentsQuerySchema.safeParse({ from: "2026-12-20", to: "2026-12-19" });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]).toMatchObject({ path: ["to"], message: "The end is before the start" });
  });

  it("refuses a malformed date on its own field, without throwing", () => {
    const result = ListAppointmentsQuerySchema.safeParse({ from: "abc", to: "abd" });
    expect(result.success).toBe(false);
    expect(new Set(result.error?.issues.map((issue) => issue.path.join(".")))).toEqual(new Set(["from", "to"]));
  });

  it("allows 62 days and refuses 63", () => {
    expect(MAX_LIST_DAYS).toBe(62);
    expect(ListAppointmentsQuerySchema.safeParse({ from: "2026-01-01", to: "2026-03-03" }).success).toBe(true);
    const result = ListAppointmentsQuerySchema.safeParse({ from: "2026-01-01", to: "2026-03-04" });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]).toMatchObject({ path: ["to"], message: "Ask for 62 days or fewer" });
  });
});

describe("ChangeAppointmentRequestSchema", () => {
  it("refuses a version below 1 or a fraction, and a missing content", () => {
    for (const fromVersion of [0, -1, 1.5]) {
      expect(ChangeAppointmentRequestSchema.safeParse({ fromVersion, content: validContent }).success).toBe(false);
    }
    expect(ChangeAppointmentRequestSchema.safeParse({ fromVersion: 1 }).success).toBe(false);
  });

  it("refuses a skipped time in a change", () => {
    const result = ChangeAppointmentRequestSchema.safeParse({
      fromVersion: 1,
      content: { ...validContent, timing: { ...validContent.timing, start: "2027-03-14T02:30" } },
    });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]).toMatchObject({
      path: ["content", "timing", "start"],
      message: "The clock skips this time that day",
    });
  });

  it("a change carries no extensions", () => {
    const parsed = ChangeAppointmentRequestSchema.parse({
      fromVersion: 1,
      content: { ...validContent, extensions: { school: { kind: "conference", parentAttendance: "required" } } },
    });
    expect(parsed.content).not.toHaveProperty("extensions");
  });
});

describe("AppointmentListResponseSchema", () => {
  it("reads back a stored skipped time", () => {
    const appointment = { ...validContent, id: APPOINTMENT, version: 1, timing: { ...validContent.timing, start: "2027-03-14T02:30" } };
    const parsed = AppointmentListResponseSchema.parse({
      timeZone: "America/Detroit",
      appointments: [appointment],
      members: [{ id: KID, displayName: "Kid A", removed: false }],
    });
    expect(parsed.appointments).toHaveLength(1);
  });
});

describe("AppointmentListReadSchema", () => {
  const stored = { ...validContent, id: APPOINTMENT, version: 1 };
  const list = (appointments: unknown[]) => ({ timeZone: "America/Detroit", appointments, members: [] });

  it("keeps the readable appointments and flags an unknown zone", () => {
    const lost = { ...stored, timing: { ...stored.timing, timeZone: "Mars/Olympus_Mons" } };
    const read = AppointmentListReadSchema.parse(list([stored, lost]));
    expect(read.appointments).toEqual([stored]);
    expect(read.unreadable).toBe(true);
  });

  it("flags a timing kind it doesn't know", () => {
    const read = AppointmentListReadSchema.parse(list([stored, { ...stored, timing: { kind: "repeating", rule: "FREQ=WEEKLY" } }]));
    expect(read.appointments).toEqual([stored]);
    expect(read.unreadable).toBe(true);
  });

  it("flags an element that isn't an appointment", () => {
    const read = AppointmentListReadSchema.parse(list([null, "x", stored]));
    expect(read.appointments).toEqual([stored]);
    expect(read.unreadable).toBe(true);
  });

  it("is not flagged when every appointment reads", () => {
    expect(AppointmentListReadSchema.parse(list([stored])).unreadable).toBe(false);
  });

  it("still refuses malformed members", () => {
    expect(AppointmentListReadSchema.safeParse({ ...list([stored]), members: [{ id: "nope" }] }).success).toBe(false);
  });

  it("still refuses a malformed zone", () => {
    expect(AppointmentListReadSchema.safeParse({ ...list([stored]), timeZone: 5 }).success).toBe(false);
  });

  it("still refuses appointments that aren't a list", () => {
    expect(AppointmentListReadSchema.safeParse({ ...list([]), appointments: {} }).success).toBe(false);
  });
});

describe("AppointmentResponseSchema", () => {
  const appointment = { ...validContent, id: APPOINTMENT, version: 1, savedAt: "2026-12-18T20:00:00.000Z" };

  it("names who saved the appointment, a person, an app, or neither", () => {
    for (const savedBy of [
      { name: "Parent A", appName: null },
      { name: "Parent A", appName: "Cal" },
      { name: null, appName: null },
    ]) {
      expect(AppointmentResponseSchema.safeParse({ appointment, members: [], savedBy }).success).toBe(true);
    }
  });

  it("reads an answer without savedBy as both names null", () => {
    const parsed = AppointmentResponseSchema.safeParse({ appointment, members: [] });
    expect(parsed.success).toBe(true);
    expect(parsed.success && parsed.data.savedBy).toEqual({ name: null, appName: null });
  });

  it("still refuses a malformed savedBy", () => {
    expect(AppointmentResponseSchema.safeParse({ appointment, members: [], savedBy: { name: 5, appName: null } }).success).toBe(false);
    expect(AppointmentResponseSchema.safeParse({ appointment, members: [], savedBy: { name: null } }).success).toBe(false);
  });
});
