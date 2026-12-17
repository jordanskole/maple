import { AppointmentChangeContentSchema, type Appointment } from "@maple/schema";
import { describe, expect, it } from "vitest";
import { draftFrom, emptyDraft, fieldOf, isWhen, moveStart, toContent } from "./draft";

const DETROIT = "America/Detroit";
const KID = "0190a000-0000-7000-8000-000000000002";

const appointment = (changes: Partial<Appointment> = {}): Appointment => ({
  id: "0190a000-0000-7000-8000-0000000000c1",
  version: 3,
  title: "Sleepover",
  description: "Bring a sleeping bag",
  location: "Kid B's friend's house",
  url: "https://school.example/forms",
  timing: { kind: "timed", start: "2026-12-18T19:00", end: "2026-12-19T10:00", timeZone: "America/Chicago" },
  status: "tentative",
  memberIds: [KID],
  extensions: { school: { kind: "event", parentAttendance: "none" } },
  ...changes,
});

describe("drafts", () => {
  it.each([
    ["timed", appointment()],
    [
      "timed with no end",
      appointment({ timing: { kind: "timed", start: "2026-12-18T19:00", end: null, timeZone: DETROIT }, status: "confirmed" }),
    ],
    ["all day", appointment({ timing: { kind: "allDay", start: "2026-12-18", endInclusive: "2026-12-20" } })],
    ["time TBD", appointment({ timing: { kind: "timeTbd", date: "2026-12-18", timeZone: DETROIT } })],
    ["cancelled", appointment({ status: "cancelled" })],
  ])("a draft from an appointment and back is the same content, less extensions (%s)", (_, from) => {
    const { id: _id, version: _version, extensions: _extensions, ...content } = from;
    expect(toContent(draftFrom(from, DETROIT))).toEqual(content);
  });

  it("blank notes become null", () => {
    const draft = { ...emptyDraft(DETROIT, "2026-12-18"), title: "Dentist", startTime: "15:30", description: "  ", location: "", url: " " };
    expect(toContent(draft)).toMatchObject({ description: null, location: null, url: null });
  });

  it("time not known yet becomes timeTbd in the chosen zone", () => {
    const draft = { ...emptyDraft(DETROIT, "2026-12-18"), title: "Forms due", when: "timeTbd" as const, timeZone: "America/Chicago" };
    expect(toContent(draft).timing).toEqual({ kind: "timeTbd", date: "2026-12-18", timeZone: "America/Chicago" });
  });

  it("a new draft is at a time, on the household's clock, confirmed, and about nobody", () => {
    const content = toContent({ ...emptyDraft(DETROIT, "2026-12-18"), title: "Dentist", startTime: "15:30" });
    expect(content).toMatchObject({
      timing: { kind: "timed", start: "2026-12-18T15:30", end: null, timeZone: DETROIT },
      status: "confirmed",
      memberIds: [],
    });
    expect(AppointmentChangeContentSchema.safeParse(content).success).toBe(true);
  });

  it("an end time with no end date ends on the start date", () => {
    const draft = { ...emptyDraft(DETROIT, "2026-12-18"), title: "Dentist", startTime: "15:30", endDate: "", endTime: "16:30" };
    expect(toContent(draft).timing).toMatchObject({ end: "2026-12-18T16:30" });
  });

  it.each([
    ["title", "title"],
    ["timing.start", "start"],
    ["content.timing.start", "start"],
    ["timing.date", "start"],
    ["timing.end", "end"],
    ["timing.endInclusive", "end"],
    ["timing.timeZone", "timeZone"],
    ["memberIds.0", "memberIds"],
    ["content.url", "url"],
    ["fromVersion", null],
  ])("puts an issue on %s beside the %s field", (path, field) => expect(fieldOf(path)).toBe(field));
});

describe("moveStart", () => {
  it("carries a new appointment's end date along with its start", () => {
    const moved = moveStart(emptyDraft(DETROIT, "2026-12-16"), "2026-12-20");
    expect([moved.startDate, moved.endDate]).toEqual(["2026-12-20", "2026-12-20"]);
  });

  it("keeps how many days an appointment covers", () => {
    const draft = { ...emptyDraft(DETROIT, "2026-12-16"), when: "allDay" as const, endDate: "2026-12-18" };
    const moved = moveStart(draft, "2026-12-30");
    expect([moved.startDate, moved.endDate]).toEqual(["2026-12-30", "2027-01-01"]);
  });

  it("leaves the end alone while the start is blank or not a date", () => {
    const draft = emptyDraft(DETROIT, "2026-12-16");
    expect(moveStart(draft, "")).toMatchObject({ startDate: "", endDate: "2026-12-16" });
  });
});

describe("isWhen", () => {
  it("knows the three kinds of timing and nothing else", () => {
    expect(["timed", "allDay", "timeTbd", "weekly"].map(isWhen)).toEqual([true, true, true, false]);
  });
});
