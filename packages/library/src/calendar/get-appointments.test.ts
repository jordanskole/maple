import { createEvent, PLACEHOLDER_HOUSEHOLD, resultFields, type ActionContext, type AppointmentSummary } from "@maple/schema";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getAppointments } from "./get-appointments.js";

const DENTIST: AppointmentSummary = { title: "Dentist", time: "9:00 AM", location: "Main St", people: ["Parent A"] };
const FORMS: AppointmentSummary = { title: "Forms due", time: "Time TBD", location: "", people: [] };

/** Runs the action for an event at `time`, in a household with these appointments. */
function run(day: "today" | "tomorrow", time: string, { timeZone = "America/Detroit" as string | null, appointments = {} as Record<string, AppointmentSummary[]> } = {}) {
  const ctx: ActionContext = {
    event: createEvent({ id: "1", source: "/test", type: "Test.Thing.Happened", time, householdid: PLACEHOLDER_HOUSEHOLD.id, data: {} }),
    idempotencyKey: "run-1:action-0",
    household: {
      householdId: PLACEHOLDER_HOUSEHOLD.id,
      timeZone: async () => timeZone,
      listAppointments: async (date) => appointments[date] ?? [],
      postMessage: async () => Promise.reject(new Error("It only reads")),
      searchMail: async () => Promise.reject(new Error("It reads no mail")),
      newMail: async () => Promise.reject(new Error("It reads no mail")),
    },
  };
  return getAppointments.run!({ day }, ctx);
}

describe("getAppointments", () => {
  // Far from every event below, so a day counted from the clock would show.
  beforeEach(() => void vi.useFakeTimers({ now: new Date("2030-01-01T12:00:00Z") }));
  afterEach(() => void vi.useRealTimers());

  it("returns today's appointments on the household clock", async () => {
    // 10:30 PM on the 18th in Detroit, already the 19th in UTC.
    const result = await run("today", "2026-12-19T03:30:00.000Z", { appointments: { "2026-12-18": [FORMS, DENTIST], "2026-12-19": [DENTIST] } });
    expect(result).toEqual({ date: "2026-12-18", dateLabel: "Friday, December 18", count: 2, summary: "2 appointments on Friday, December 18", items: [FORMS, DENTIST] });
    expect(getAppointments.output!.parse(result)).toEqual(result);
  });

  it("gives an empty list on a day with nothing", async () => {
    expect(await run("tomorrow", "2026-12-18T12:00:00.000Z")).toEqual({ date: "2026-12-19", dateLabel: "Saturday, December 19", count: 0, summary: "Nothing on the calendar for Saturday, December 19", items: [] });
  });

  it("says one appointment in the singular", async () => {
    const { summary } = await run("today", "2026-12-18T12:00:00.000Z", { appointments: { "2026-12-18": [DENTIST] } });
    expect(summary).toBe("1 appointment on Friday, December 18");
  });

  it.each([
    // 12:30 AM on a 25-hour day, and 11:30 PM the night before a 23-hour one: 24 hours later is the wrong date.
    ["the clocks go back", "2026-11-01T04:30:00.000Z", "2026-11-02"],
    ["the clocks go forward", "2026-03-08T04:30:00.000Z", "2026-03-08"],
  ])("tomorrow is the next local day when %s", async (_name, time, date) => {
    expect((await run("tomorrow", time)).date).toBe(date);
  });

  it("counts the day from the event's time, not the clock", async () => {
    expect((await run("today", "2026-12-18T12:00:00.000Z")).date).toBe("2026-12-18");
  });

  it("fails when the household has no time zone", async () => {
    await expect(run("today", "2026-12-18T12:00:00.000Z", { timeZone: null })).rejects.toThrow("Set the household's time zone first");
  });

  it("means today unless told otherwise", () => expect(getAppointments.params.parse({})).toEqual({ day: "today" }));

  it("names every result in words", () => {
    expect(resultFields(getAppointments.output!)).toEqual([
      { path: ["date"], label: "Date", kind: "value" },
      { path: ["dateLabel"], label: "Date in words", kind: "value" },
      { path: ["count"], label: "How many", kind: "value" },
      { path: ["summary"], label: "Summary", kind: "value" },
      {
        path: ["items"],
        label: "Appointments",
        kind: "list",
        items: [
          { path: ["title"], label: "Title", kind: "value" },
          { path: ["time"], label: "Time", kind: "value" },
          { path: ["location"], label: "Location", kind: "value" },
          { path: ["people"], label: "People", kind: "list", items: [] },
        ],
      },
    ]);
  });
});
