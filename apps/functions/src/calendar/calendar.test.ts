import type { Appointment, Timing } from "@maple/schema";
import { describe, expect, it } from "vitest";
import { agendaWindow } from "./calendar.js";

const DETROIT = "America/Detroit";
let n = 0;
const appointment = (timing: Timing): Appointment => ({
  id: `0190a000-0000-7000-8000-${String(++n).padStart(12, "0")}`,
  version: 1,
  title: "Something",
  description: null,
  location: null,
  url: null,
  timing,
  status: "confirmed",
  memberIds: [],
  extensions: {},
});
const timed = (start: string, end: string | null, timeZone = DETROIT) =>
  appointment({ kind: "timed", start, end, timeZone });
const allDay = (start: string, endInclusive: string) => appointment({ kind: "allDay", start, endInclusive });

describe("agendaWindow", () => {
  it("moves a late Los Angeles appointment to the next Detroit day", () => {
    const la = timed("2026-12-18T22:30", null, "America/Los_Angeles"); // 1:30 AM on the 19th in Detroit
    expect(agendaWindow([la], DETROIT, { from: "2026-12-18", to: "2026-12-18" })).toEqual([]);
    expect(agendaWindow([la], DETROIT, { from: "2026-12-19", to: "2026-12-19" })).toEqual([la]);
  });

  it("keeps an all-day appointment that started before the range", () => {
    const fair = allDay("2026-12-14", "2026-12-17");
    expect(agendaWindow([fair], DETROIT, { from: "2026-12-16", to: "2026-12-20" })).toEqual([fair]);
  });

  it("keeps a timed appointment with no end that starts in the range", () => {
    const soon = timed("2026-12-20T09:00", null);
    expect(agendaWindow([soon], DETROIT, { from: "2026-12-20", to: "2026-12-20" })).toEqual([soon]);
  });

  it("leaves out one that ends as the range starts, and keeps the input order", () => {
    const before = timed("2026-12-19T22:00", "2026-12-20T00:00");
    const b = timed("2026-12-20T10:00", "2026-12-20T11:00");
    const a = timed("2026-12-20T08:00", "2026-12-20T09:00");
    expect(agendaWindow([before, b, a], DETROIT, { from: "2026-12-20", to: "2026-12-20" })).toEqual([b, a]);
  });
});
