import type { Appointment, Timing } from "@maple/schema";
import { describe, expect, it } from "vitest";
import { agendaDays, localDate } from "./agenda.js";

const DETROIT = "America/Detroit";
let n = 0;
const make = (timing: Timing, title = "Something"): Appointment => ({
  id: `0190a000-0000-7000-8000-${String(++n).padStart(12, "0")}`,
  version: 1,
  title,
  description: null,
  location: null,
  url: null,
  timing,
  status: "confirmed",
  memberIds: [],
  extensions: {},
});
const allDay = (start: string, endInclusive: string, title?: string) => make({ kind: "allDay", start, endInclusive }, title);
const timed = (start: string, end: string | null, timeZone = DETROIT, title?: string) =>
  make({ kind: "timed", start, end, timeZone }, title);
const tbd = (date: string, title?: string) => make({ kind: "timeTbd", date, timeZone: DETROIT }, title);

describe("agendaDays", () => {
  it("an all-day appointment over two days gets a row on each", () => {
    const camp = allDay("2026-12-18", "2026-12-19");
    expect(agendaDays([camp], DETROIT, { from: "2026-12-16", to: "2026-12-31" })).toEqual([
      { date: "2026-12-18", entries: [{ appointment: camp, part: { day: 1, of: 2 }, continues: false }] },
      { date: "2026-12-19", entries: [{ appointment: camp, part: { day: 2, of: 2 }, continues: false }] },
    ]);
  });

  it("a one-day all-day appointment has no part", () => {
    const day = allDay("2026-12-18", "2026-12-18");
    expect(agendaDays([day], DETROIT, { from: "2026-12-18", to: "2026-12-18" })[0]!.entries[0]!.part).toBeNull();
  });

  it("an all-day appointment that began before the range numbers its days from its own start", () => {
    const fair = allDay("2026-12-14", "2026-12-17");
    const days = agendaDays([fair], DETROIT, { from: "2026-12-16", to: "2026-12-31" });
    expect(days.map((d) => d.date)).toEqual(["2026-12-16", "2026-12-17"]);
    expect(days[0]!.entries[0]!.part).toEqual({ day: 3, of: 4 });
  });

  it("a late Los Angeles appointment groups on the next Detroit day", () => {
    const call = timed("2026-12-18T22:30", null, "America/Los_Angeles");
    expect(agendaDays([call], DETROIT, { from: "2026-12-18", to: "2026-12-19" })).toEqual([
      { date: "2026-12-19", entries: [{ appointment: call, part: null, continues: false }] },
    ]);
  });

  it("an overnight appointment appears on both days, continuing on the second", () => {
    const sleepover = timed("2026-12-18T19:00", "2026-12-19T10:00");
    expect(agendaDays([sleepover], DETROIT, { from: "2026-12-18", to: "2026-12-19" })).toEqual([
      { date: "2026-12-18", entries: [{ appointment: sleepover, part: null, continues: false }] },
      { date: "2026-12-19", entries: [{ appointment: sleepover, part: null, continues: true }] },
    ]);
  });

  it("one that ends at midnight stays on its day", () => {
    const late = timed("2026-12-18T22:00", "2026-12-19T00:00");
    expect(agendaDays([late], DETROIT, { from: "2026-12-18", to: "2026-12-19" }).map((d) => d.date)).toEqual(["2026-12-18"]);
  });

  it("orders all-day, then time TBD, then timed", () => {
    const b = timed("2026-12-18T09:00", null, DETROIT, "B");
    const a = timed("2026-12-18T09:00", null, DETROIT, "A");
    const early = timed("2026-12-18T08:00", null, DETROIT, "Z");
    const maybe = tbd("2026-12-18");
    const holiday = allDay("2026-12-18", "2026-12-18");
    const [day] = agendaDays([b, a, early, maybe, holiday], DETROIT, { from: "2026-12-18", to: "2026-12-18" });
    expect(day!.entries.map((e) => e.appointment)).toEqual([holiday, maybe, early, a, b]);
  });

  it("leaves out empty days", () => {
    const first = timed("2026-12-16T09:00", null);
    const last = timed("2026-12-20T09:00", null);
    expect(agendaDays([last, first], DETROIT, { from: "2026-12-16", to: "2026-12-20" }).map((d) => d.date)).toEqual([
      "2026-12-16",
      "2026-12-20",
    ]);
  });
});

describe("localDate", () => {
  it("reads an instant's date on the household's clock", () => {
    const instant = new Date("2026-12-19T03:30:00Z"); // 10:30 PM on the 18th in Detroit
    expect(localDate(instant, DETROIT)).toBe("2026-12-18");
    expect(localDate(instant, "Europe/London")).toBe("2026-12-19");
  });
});
