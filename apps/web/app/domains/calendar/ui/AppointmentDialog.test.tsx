// @vitest-environment jsdom
import { ChangeAppointmentRequestSchema, CreateAppointmentRequestSchema, type Appointment, type AppointmentResponse } from "@maple/schema";
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { KID_A, KID_B, ok, PARENT_A, refuse, renderCalendar, type Json, type TestReply, type TestRequest } from "./testApp";

const DETROIT = "America/Detroit";
const KID_C = "0190a000-0000-7000-8000-000000000004";
const ID = "0190a000-0000-7000-8000-0000000000c1";

const dentist = (changes: Partial<Appointment> = {}): Appointment => ({
  id: ID,
  version: 1,
  title: "Dentist",
  description: null,
  location: null,
  url: null,
  timing: { kind: "timed", start: "2026-12-15T15:30", end: null, timeZone: DETROIT },
  status: "confirmed",
  memberIds: [KID_B],
  extensions: { school: { kind: "other", parentAttendance: "none" } },
  ...changes,
});
const PEOPLE = [
  { id: KID_A, displayName: "Kid A" },
  { id: KID_B, displayName: "Kid B" },
  { id: PARENT_A, displayName: "Parent A" },
];
const SAVED_BY = { name: null, appName: null };
const named = (removed: string[] = []) =>
  [...PEOPLE, { id: KID_C, displayName: "Kid C" }].map((p) => ({ ...p, removed: removed.includes(p.id) }));

/** A household with `listed` on today, unless `reply` answers first. `latest` is what the appointment read answers. */
function server({
  listed = [] as Appointment[],
  latest = listed[0],
  members = named(),
  savedBy = SAVED_BY,
  reply,
}: {
  listed?: Appointment[];
  latest?: Appointment;
  members?: ReturnType<typeof named>;
  savedBy?: AppointmentResponse["savedBy"];
  reply?: (r: TestRequest) => TestReply | undefined;
} = {}) {
  return (request: TestRequest): TestReply => {
    const answered = reply?.(request);
    if (answered) return answered;
    const { method, path } = request;
    if (method === "GET" && path === "/v1/household")
      return ok({ id: "0190a000-0000-7000-8000-0000000000ff", name: "Placeholder", timeZone: DETROIT });
    if (method === "GET" && path.startsWith("/v1/calendar/appointments?"))
      return ok({ timeZone: DETROIT, appointments: listed as Json, members });
    if (method === "GET" && path === `/v1/calendar/appointments/${ID}`) return ok({ appointment: latest as Json, members, savedBy });
    if (method === "GET" && path === "/v1/calendar/people") return ok({ members: PEOPLE });
    throw new Error(`No answer for ${method} ${path}`);
  };
}

/** A field by its label; a required one's label ends in an asterisk. */
const field = (label: string) => screen.getByLabelText(new RegExp(`^${label}\\*?$`), { selector: "input, select, textarea" });
const type = (label: string, value: string) => fireEvent.change(field(label), { target: { value } });
/** Ticks a box and waits until it shows as ticked. */
async function tick(box: HTMLElement) {
  fireEvent.click(box);
  await waitFor(() => expect((box as HTMLInputElement).checked).toBe(true));
}
const sent = (requests: TestRequest[], method: string) => requests.filter((r) => r.method === method);

async function openAdd() {
  fireEvent.click(await screen.findByRole("button", { name: "Add" }));
  return screen.findByRole("dialog", { name: "Add appointment" });
}
async function openEdit() {
  fireEvent.click(await screen.findByRole("button", { name: /Dentist/ }));
  return screen.findByRole("dialog", { name: "Change appointment" });
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-15T17:00:00Z"));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("who saved it", () => {
  it.each([
    [{ name: "Parent A", appName: "Hearth" }, "Saved by Parent A via Hearth"],
    [{ name: "Parent A", appName: null }, "Saved by Parent A"],
    [{ name: "<b>Parent A</b>", appName: "<i>Hearth</i>" }, "Saved by <b>Parent A</b> via <i>Hearth</i>"],
  ])("shows %o", async (savedBy, text) => {
    renderCalendar(server({ listed: [dentist()], savedBy }));
    await openEdit();
    expect((await screen.findByText(/^Saved by/)).textContent).toBe(text);
  });

  it.each([{ name: null, appName: null }, { name: null, appName: "Hearth" }])("shows nothing without a person's name: %o", async (savedBy) => {
    const { requests } = renderCalendar(server({ listed: [dentist()], savedBy }));
    await openEdit();
    await waitFor(() => expect(requests.map((r) => r.path)).toContain(`/v1/calendar/appointments/${ID}`));
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(screen.queryByText(/Saved/)).toBeNull();
  });

  it("names nobody while the form shows an older version than the one they saved", async () => {
    const theirs = dentist({ version: 2, title: "Dentist, moved" });
    renderCalendar(
      server({
        listed: [dentist()],
        latest: theirs,
        savedBy: { name: "Parent B", appName: null },
        reply: (r) => (r.method === "PUT" ? refuse(409, "CONFLICT", "Someone else changed this.") : undefined),
      }),
    );
    await openEdit();
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    const load = await screen.findByRole("button", { name: "Load their version" });
    expect(screen.queryByText(/Saved by/)).toBeNull();
    fireEvent.click(load);
    expect(await screen.findByText("Saved by Parent B")).toBeTruthy();
  });
});

describe("AppointmentDialog", () => {
  it("adds an appointment and closes", async () => {
    const { requests } = renderCalendar(
      server({ reply: (r) => (r.method === "POST" ? ok({ appointment: dentist() as Json, members: named(), savedBy: SAVED_BY }, 201) : undefined) }),
    );
    await openAdd();
    type("Title", "Dentist");
    type("Start time", "15:30");
    await tick(await screen.findByRole("checkbox", { name: "Kid B" }));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    const [post] = sent(requests, "POST");
    expect(CreateAppointmentRequestSchema.parse(post!.body)).toMatchObject({
      title: "Dentist",
      timing: { kind: "timed", start: "2026-12-15T15:30", end: null, timeZone: DETROIT },
      memberIds: [KID_B],
      extensions: {},
    });
  });

  it("shows a skipped time on the start field", async () => {
    const { requests } = renderCalendar(server());
    await openAdd();
    type("Title", "Too early");
    type("Start date", "2027-03-14");
    type("Start time", "02:30");
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("The clock skips this time that day")).toBeTruthy();
    expect(field("Start time").getAttribute("aria-invalid")).toBe("true");
    expect(sent(requests, "POST")).toEqual([]);
  });

  it("shows the server's field error beside its field", async () => {
    renderCalendar(
      server({
        reply: (r) =>
          r.method === "POST"
            ? refuse(400, "VALIDATION_ERROR", "The request is not valid.", [
                { path: "memberIds", message: "Choose people who are in the household" },
              ])
            : undefined,
      }),
    );
    await openAdd();
    type("Title", "Dentist");
    type("Start time", "15:30");
    await tick(await screen.findByRole("checkbox", { name: "Kid B" }));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Choose people who are in the household")).toBeTruthy();
  });

  it("a 409 keeps the form and offers Load their version", async () => {
    const theirs = dentist({ version: 2, title: "Dentist (moved)" });
    let changed = false;
    const { requests } = renderCalendar(
      server({
        listed: [dentist()],
        reply: (r) => {
          if (r.method === "PUT") {
            changed = true;
            return refuse(409, "CONFLICT", "Someone changed this appointment while you were editing it.");
          }
          if (r.method === "GET" && r.path === `/v1/calendar/appointments/${ID}` && changed)
            return ok({ appointment: theirs as Json, members: named(), savedBy: SAVED_BY });
          return undefined;
        },
      }),
    );
    const dialog = await openEdit();
    type("Title", "Dentist (mine)");
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    expect(await within(dialog).findByText("Someone changed this appointment while you were editing it.")).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("button", { name: "Load their version" }));
    await waitFor(() => expect((field("Title") as HTMLInputElement).value).toBe("Dentist (moved)"));

    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(sent(requests, "PUT")).toHaveLength(2));
    expect(ChangeAppointmentRequestSchema.parse(sent(requests, "PUT")[1]!.body).fromVersion).toBe(2);
  });

  it("Load their version says when they cancelled it, and offers no Save", async () => {
    let changed = false;
    const { requests } = renderCalendar(
      server({
        listed: [dentist()],
        reply: (r) => {
          if (r.method === "PUT") {
            changed = true;
            return refuse(409, "CONFLICT", "Someone changed this appointment while you were editing it.");
          }
          if (r.method === "GET" && r.path === `/v1/calendar/appointments/${ID}` && changed)
            return ok({ appointment: dentist({ version: 2, status: "cancelled" }) as Json, members: named(), savedBy: SAVED_BY });
          return undefined;
        },
      }),
    );
    const dialog = await openEdit();
    type("Title", "Dentist (mine)");
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    fireEvent.click(await within(dialog).findByRole("button", { name: "Load their version" }));
    expect(await within(dialog).findByText("It was cancelled while you were editing it.")).toBeTruthy();
    expect(within(dialog).queryByRole("button", { name: "Save" })).toBeNull();
    expect(sent(requests, "PUT")).toHaveLength(1);
  });

  it("Load their version that can't be read keeps the edits and says so", async () => {
    let changed = false;
    renderCalendar(
      server({
        listed: [dentist()],
        reply: (r) => {
          if (r.method === "PUT") {
            changed = true;
            return refuse(409, "CONFLICT", "Someone changed this appointment while you were editing it.");
          }
          if (r.method === "GET" && r.path === `/v1/calendar/appointments/${ID}` && changed)
            return refuse(503, "INTERNAL_ERROR", "The calendar is unavailable.");
          return undefined;
        },
      }),
    );
    const dialog = await openEdit();
    type("Title", "Dentist (mine)");
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    fireEvent.click(await within(dialog).findByRole("button", { name: "Load their version" }));
    expect(await within(dialog).findByText(/Their version couldn't be loaded/)).toBeTruthy();
    expect((field("Title") as HTMLInputElement).value).toBe("Dentist (mine)");
    expect(within(dialog).getByRole("button", { name: "Load their version" })).toBeTruthy();
  });

  it("saving again clears the note that their version couldn't be loaded", async () => {
    let changed = false;
    renderCalendar(
      server({
        listed: [dentist()],
        reply: (r) => {
          if (r.method === "PUT") {
            changed = true;
            return refuse(409, "CONFLICT", "Someone changed this appointment while you were editing it.");
          }
          if (r.method === "GET" && r.path === `/v1/calendar/appointments/${ID}` && changed)
            return refuse(503, "INTERNAL_ERROR", "The calendar is unavailable.");
          return undefined;
        },
      }),
    );
    const dialog = await openEdit();
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    fireEvent.click(await within(dialog).findByRole("button", { name: "Load their version" }));
    await within(dialog).findByText(/Their version couldn't be loaded/);
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(within(dialog).queryByText(/Their version couldn't be loaded/)).toBeNull());
  });

  it("an end date with no end time says to choose one", async () => {
    const { requests } = renderCalendar(server());
    await openAdd();
    type("Title", "Trip");
    type("Start time", "09:00");
    type("End date", "2026-12-31");
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Choose an end time, or end on the start date")).toBeTruthy();
    expect(sent(requests, "POST")).toEqual([]);
  });

  it("moving the start date carries the end date along", async () => {
    renderCalendar(server());
    await openAdd();
    type("Start date", "2026-12-30");
    expect((field("End date") as HTMLInputElement).value).toBe("2026-12-30");
  });

  it("an empty start time says to choose one", async () => {
    const { requests } = renderCalendar(server());
    await openAdd();
    type("Title", "Dentist");
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Choose a start time")).toBeTruthy();
    expect(field("Start time").getAttribute("aria-invalid")).toBe("true");
    expect(screen.queryByText(/must match pattern/)).toBeNull();
    expect(sent(requests, "POST")).toEqual([]);
  });

  it("a timeout on add turns Save into Save again", async () => {
    renderCalendar(server({ reply: (r) => (r.method === "POST" ? refuse(503, "INTERNAL_ERROR", "Something went wrong.") : undefined) }));
    await openAdd();
    type("Title", "Dentist");
    type("Start time", "15:30");
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByRole("button", { name: "Save again" })).toBeTruthy();
    expect(screen.getByText(/It may have been added/)).toBeTruthy();
  });

  it("cancelling asks first, then PUTs status cancelled", async () => {
    const { requests } = renderCalendar(
      server({
        listed: [dentist()],
        reply: (r) =>
          r.method === "PUT" ? ok({ appointment: dentist({ version: 2, status: "cancelled" }) as Json, members: named(), savedBy: SAVED_BY }) : undefined,
      }),
    );
    const dialog = await openEdit();
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel appointment" }));
    expect(sent(requests, "PUT")).toEqual([]);
    fireEvent.click(within(dialog).getByRole("button", { name: "Yes, cancel it" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    const body = ChangeAppointmentRequestSchema.parse(sent(requests, "PUT")[0]!.body);
    expect(body).toMatchObject({ fromVersion: 1, content: { status: "cancelled", title: "Dentist" } });
  });

  it("cancelling is checked like a save: a stored time the clock now skips is said on its field, and nothing is sent", async () => {
    vi.setSystemTime(new Date("2027-03-12T17:00:00Z"));
    const skipped = { kind: "timed", start: "2027-03-14T02:30", end: null, timeZone: DETROIT } as const;
    const { requests } = renderCalendar(server({ listed: [dentist({ timing: skipped })] }));
    const dialog = await openEdit();
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel appointment" }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Yes, cancel it" }));
    expect(field("Start time").getAttribute("aria-invalid")).toBe("true");
    expect(sent(requests, "PUT")).toEqual([]);
  });

  it("cancelling clears the form's own problems, so only the cancel's result shows", async () => {
    renderCalendar(
      server({
        listed: [dentist()],
        reply: (r) => (r.method === "PUT" ? refuse(503, "INTERNAL_ERROR", "The calendar is unavailable.") : undefined),
      }),
    );
    const dialog = await openEdit();
    type("Start time", "");
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    expect(await within(dialog).findByText("Choose a start time")).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel appointment" }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Yes, cancel it" }));
    expect(await within(dialog).findByText("The calendar is unavailable.")).toBeTruthy();
    expect(within(dialog).queryByText("Choose a start time")).toBeNull();
  });

  it("a removed person it already names stays checked and is marked removed", async () => {
    renderCalendar(server({ listed: [dentist({ memberIds: [KID_B, KID_C] })], members: named([KID_C]) }));
    const dialog = await openEdit();
    const removed = (await within(dialog).findByRole("checkbox", { name: "Kid C (removed)" })) as HTMLInputElement;
    expect(removed.checked).toBe(true);
    expect((within(dialog).getByRole("checkbox", { name: "Kid B" }) as HTMLInputElement).checked).toBe(true);
    expect((within(dialog).getByRole("checkbox", { name: "Kid A" }) as HTMLInputElement).checked).toBe(false);
  });

  it("editing sends no extensions", async () => {
    const { requests } = renderCalendar(
      server({
        listed: [dentist()],
        reply: (r) => (r.method === "PUT" ? ok({ appointment: dentist({ version: 2 }) as Json, members: named(), savedBy: SAVED_BY }) : undefined),
      }),
    );
    const dialog = await openEdit();
    type("Location", "Main St");
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(sent(requests, "PUT")).toHaveLength(1));
    const [put] = sent(requests, "PUT");
    expect(put!.path).toBe(`/v1/calendar/appointments/${ID}`);
    expect(put!.body).toMatchObject({ fromVersion: 1, content: { location: "Main St" } });
    expect((put!.body as { content: object }).content).not.toHaveProperty("extensions");
  });

  it("Tentative is off by default, and ticking it saves status tentative", async () => {
    const { requests } = renderCalendar(
      server({ reply: (r) => (r.method === "POST" ? ok({ appointment: dentist() as Json, members: named(), savedBy: SAVED_BY }, 201) : undefined) }),
    );
    await openAdd();
    const tentative = screen.getByRole("checkbox", { name: "Tentative" }) as HTMLInputElement;
    expect(tentative.checked).toBe(false);
    type("Title", "Dentist");
    type("Start time", "15:30");
    await tick(tentative);
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(sent(requests, "POST")).toHaveLength(1));
    expect(sent(requests, "POST")[0]!.body).toMatchObject({ status: "tentative" });
  });
});
