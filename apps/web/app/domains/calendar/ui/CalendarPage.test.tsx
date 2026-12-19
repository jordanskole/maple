// @vitest-environment jsdom
import type { Appointment } from "@maple/schema";
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { KID, KID_A, KID_B, ok, PARENT_A, renderCalendar, type TestRequest, type TestReply } from "./testApp";

const DETROIT = "America/Detroit";
const household = (timeZone: string | null = DETROIT) => ({ id: "0190a000-0000-7000-8000-0000000000ff", name: "Placeholder", timeZone });
let n = 0;
const appointment = (changes: Partial<Appointment> = {}): Appointment => ({
  id: `0190a000-0000-7000-8000-${String(++n).padStart(12, "0")}`,
  version: 1,
  title: "Dentist",
  description: null,
  location: null,
  url: null,
  timing: { kind: "timed", start: "2026-12-15T15:30", end: null, timeZone: DETROIT },
  status: "confirmed",
  memberIds: [KID_B, PARENT_A],
  extensions: {},
  ...changes,
});
const MEMBERS = [
  { id: KID_A, displayName: "Kid A", removed: false },
  { id: KID_B, displayName: "Kid B", removed: false },
  { id: PARENT_A, displayName: "Parent A", removed: false },
];

/** A server with a household and one list for every range, unless `extra` answers first. */
function server(
  options: { timeZone?: string | null; appointments?: Appointment[]; extra?: (r: TestRequest) => TestReply | undefined } = {},
) {
  let timeZone = options.timeZone === undefined ? DETROIT : options.timeZone;
  return (request: TestRequest): TestReply => {
    const extra = options.extra?.(request);
    if (extra) return extra;
    if (request.method === "GET" && request.path === "/v1/household") return ok(household(timeZone));
    if (request.method === "PATCH" && request.path === "/v1/household") {
      timeZone = (request.body as { timeZone: string }).timeZone;
      return ok(household(timeZone));
    }
    if (request.method === "GET" && request.path.startsWith("/v1/calendar/appointments?")) {
      const first = request.path.includes("from=2026-12-15");
      return ok({ timeZone, appointments: first ? (options.appointments ?? []) : [], members: MEMBERS });
    }
    if (request.method === "GET" && request.path === "/v1/calendar/people")
      return ok({ members: MEMBERS.map(({ id, displayName }) => ({ id, displayName })) });
    throw new Error(`No answer for ${request.method} ${request.path}`);
  };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-15T17:00:00Z")); // noon in Detroit
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("CalendarPage", () => {
  it("lists appointments under their days, with names", async () => {
    renderCalendar(
      server({
        appointments: [
          appointment(),
          appointment({
            title: "Field trip forms due",
            timing: { kind: "timeTbd", date: "2026-12-15", timeZone: DETROIT },
            memberIds: [KID_A],
          }),
          appointment({ title: "Holiday concert", timing: { kind: "timed", start: "2026-12-16T18:00", end: null, timeZone: DETROIT } }),
        ],
      }),
    );
    const today = await screen.findByRole("region", { name: "Today · Tue Dec 15" });
    const rows = within(today).getAllByRole("listitem");
    expect(rows.map((row) => row.textContent)).toEqual(["Time TBDField trip forms dueKid A", "3:30 PMDentistKid B, Parent A"]);
    const tomorrow = screen.getByRole("region", { name: "Wed Dec 16" });
    expect(within(tomorrow).getByText("Holiday concert")).toBeTruthy();
  });

  it("marks a tentative appointment, and a removed person", async () => {
    renderCalendar(
      server({
        appointments: [appointment({ status: "tentative", memberIds: [KID_A] })],
        extra: (r) =>
          r.path.startsWith("/v1/calendar/appointments?from=2026-12-15")
            ? ok({
                timeZone: DETROIT,
                appointments: [appointment({ status: "tentative", memberIds: [KID_A] })],
                members: [{ id: KID_A, displayName: "Kid A", removed: true }],
              })
            : undefined,
      }),
    );
    expect(await screen.findByText("Tentative")).toBeTruthy();
    expect(screen.getByText("Kid A (removed)")).toBeTruthy();
  });

  it("names another zone's city", async () => {
    renderCalendar(
      server({
        appointments: [appointment({ timing: { kind: "timed", start: "2026-12-15T14:00", end: null, timeZone: "America/Chicago" } })],
      }),
    );
    expect(await screen.findByText("3:00 PM (Chicago)")).toBeTruthy();
  });

  it("shows the zone panel to a parent when the household has none", async () => {
    renderCalendar(server({ timeZone: null }));
    expect(await screen.findByRole("heading", { name: "Choose your household's time zone" })).toBeTruthy();
    expect(screen.getByRole("combobox", { name: "Time zone" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Save" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Add" })).toBeNull();
  });

  it("saving a zone PATCHes it and then shows the list", async () => {
    const { requests } = renderCalendar(server({ timeZone: null, appointments: [appointment()] }));
    fireEvent.change(await screen.findByRole("combobox", { name: "Time zone" }), { target: { value: DETROIT } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Dentist")).toBeTruthy();
    expect(requests).toContainEqual({ method: "PATCH", path: "/v1/household", body: { timeZone: DETROIT } });
  });

  it("tells a kid the calendar isn't set up yet", async () => {
    renderCalendar(server({ timeZone: null }), KID);
    expect(await screen.findByText("Your calendar isn't set up yet.")).toBeTruthy();
    expect(screen.queryByRole("combobox")).toBeNull();
  });

  const UNKNOWN_ZONE = "Mars/Olympus_Mons";
  const ZONE_NOTICE = `This device doesn't know your household's time zone (${UNKNOWN_ZONE}). Update the app to see the calendar.`;

  it.each([
    ["a parent", undefined],
    ["a kid", KID],
  ])("tells %s when this device doesn't know the household's zone, and offers no other", async (_who, permissions) => {
    const { requests } = renderCalendar(server({ timeZone: UNKNOWN_ZONE, appointments: [appointment()] }), permissions);
    expect(await screen.findByText(ZONE_NOTICE)).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Calendar" })).toBeTruthy();
    expect(screen.queryByRole("combobox")).toBeNull();
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.queryByText("Your calendar isn't set up yet.")).toBeNull();
    expect(requests.map((r) => r.path)).toEqual(["/v1/household"]);
  });

  it("replaces the list and an open form when the zone becomes one this device doesn't know", async () => {
    let timeZone = DETROIT;
    const extra = (r: TestRequest) => (r.method === "GET" && r.path === "/v1/household" ? ok(household(timeZone)) : undefined);
    renderCalendar(server({ appointments: [appointment()], extra }));
    fireEvent.click(await screen.findByRole("button", { name: /Dentist/ }));
    expect(await screen.findByRole("dialog")).toBeTruthy();
    timeZone = UNKNOWN_ZONE;
    // Coming back to the window loads the household again.
    fireEvent(window, new Event("visibilitychange"));
    expect(await screen.findByText(ZONE_NOTICE)).toBeTruthy();
    expect(screen.queryByText("Dentist")).toBeNull();
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    // Known again: the list comes back, but not the form nobody just opened.
    timeZone = DETROIT;
    fireEvent(window, new Event("visibilitychange"));
    expect(await screen.findByText("Dentist")).toBeTruthy();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("a kid sees no Add button, and their rows don't open", async () => {
    renderCalendar(server({ appointments: [appointment()] }), KID);
    expect(await screen.findByText("Dentist")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Add" })).toBeNull();
    expect(screen.queryByRole("button", { name: /Dentist/ })).toBeNull();
  });

  it("a parent's rows open", async () => {
    renderCalendar(server({ appointments: [appointment()] }));
    expect(await screen.findByRole("button", { name: /Dentist/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Add" })).toBeTruthy();
  });

  it("Show more asks for the next three weeks", async () => {
    const { requests } = renderCalendar(server({ appointments: [appointment()] }));
    await screen.findByText("Dentist");
    expect(requests.map((r) => r.path)).toContain("/v1/calendar/appointments?from=2026-12-15&to=2027-01-04");
    fireEvent.click(screen.getByRole("button", { name: "Show more" }));
    await waitFor(() => expect(requests.map((r) => r.path)).toContain("/v1/calendar/appointments?from=2027-01-05&to=2027-01-25"));
    expect(await screen.findByText("Nothing on from Tue Jan 5 to Mon Jan 25.")).toBeTruthy();
    expect(screen.getByText("Dentist")).toBeTruthy();
  });

  const NOTICE = "Some appointments can't be shown on this device. Update the app to see them.";
  const lost = () => appointment({ title: "Lost", timing: { kind: "timed", start: "2026-12-15T14:00", end: null, timeZone: "Mars/Olympus_Mons" } });

  it("shows what it can read, and says some can't be shown", async () => {
    renderCalendar(server({ appointments: [appointment(), lost()] }));
    expect(await screen.findByText("Dentist")).toBeTruthy();
    expect(screen.getByText(NOTICE)).toBeTruthy();
    expect(screen.queryByText("Lost")).toBeNull();
  });

  it("says some can't be shown instead of nothing on", async () => {
    renderCalendar(server({ appointments: [lost()] }));
    expect(await screen.findByText(NOTICE)).toBeTruthy();
    expect(screen.queryByText("Nothing on from Tue Dec 15 to Mon Jan 4.")).toBeNull();
  });

  it("an empty range says so and still offers Show more", async () => {
    renderCalendar(server());
    expect(await screen.findByText("Nothing on from Tue Dec 15 to Mon Jan 4.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Show more" })).toBeTruthy();
  });
});
