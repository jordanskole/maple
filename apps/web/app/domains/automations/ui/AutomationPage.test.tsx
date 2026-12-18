// @vitest-environment jsdom
import type { AutomationDetail, AutomationRun } from "@maple/schema";
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { FAMILY, ok, refuse, renderApp, type TestReply, type TestRequest } from "./testApp";

const ID = "0190a000-0000-7000-8000-0000000000b1";
const runId = (n: number) => `0190a000-0000-7000-8000-0000000000c${n}`;
const SUMMARY = "Chicago, Illinois: high 56°, low 36°, drizzle, 32% chance of rain";

const weather: AutomationDetail = {
  id: ID,
  name: "Morning weather",
  enabled: true,
  version: 1,
  config: {
    trigger: { eventType: "Core.Schedule.Fired", time: "08:00", days: ["mon", "tue", "wed", "thu", "fri", "sat", "sun"], timeZone: "America/Chicago" },
    actions: [{ order: 0, action: { type: "getForecast", place: "Chicago, IL", units: "fahrenheit" } }],
  },
};
type RunAction = AutomationRun["actions"][number];
const action = (changes: Partial<RunAction> = {}): RunAction => ({
  position: 0,
  type: "getForecast",
  status: "done",
  startedAt: "2026-12-12T14:00:00.000Z",
  finishedAt: "2026-12-12T14:00:00.400Z",
  output: { summary: SUMMARY, high: 56 },
  error: null,
  ...changes,
});
const run = (changes: Partial<AutomationRun> = {}): AutomationRun => ({
  id: runId(1),
  status: "done",
  startedAt: "2026-12-12T14:00:00.000Z", // 8:00 in Chicago
  finishedAt: "2026-12-12T14:00:01.000Z",
  error: null,
  trigger: { type: "Core.Schedule.Fired", data: {} },
  actions: [action()],
  ...changes,
});

function setup({ automation = weather, runs = [run()], permissions }: { automation?: AutomationDetail; runs?: AutomationRun[]; permissions?: string[] } = {}) {
  const server = { automation, runs, reply: (_request: TestRequest): TestReply | Promise<TestReply> | undefined => undefined };
  const app = renderApp(
    `/automations/${ID}`,
    async (request) => {
      const reply = await server.reply(request);
      if (reply) return reply;
      if (request.method === "PATCH") return ok((server.automation = { ...server.automation, ...(request.body as object) }));
      if (request.method === "POST") return ok({}, 202);
      return ok(request.path.endsWith("/runs") ? server.runs : server.automation);
    },
    permissions,
  );
  const sent = (method: string, suffix = "") => app.requests.filter((r) => r.method === method && r.path === `/v1/automations/${ID}${suffix}`);
  return { ...app, server, sent };
}

const steps = async () => within(await screen.findByRole("list", { name: "Steps" })).getAllByRole("listitem").map((step) => step.textContent);
const click = async (name: string | RegExp) => fireEvent.click(await screen.findByRole("button", { name }));

beforeAll(() => {
  // Nobody should see the zone of the machine: Tokyo is a day ahead of Chicago's morning.
  process.env.TZ = "Asia/Tokyo";
});
beforeEach(() => void vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} }));
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("an automation's page", () => {
  it("says what the automation does, and when", async () => {
    setup();
    expect(await screen.findByRole("heading", { name: "Morning weather" })).toBeTruthy();
    expect(screen.getByText("Every day at 8:00 AM, America/Chicago")).toBeTruthy();
    expect(screen.getByText("1. Get the forecast")).toBeTruthy();
    expect(screen.getByText("Chicago, IL, fahrenheit")).toBeTruthy();
  });

  it("says how long a wait is in words", async () => {
    setup({ automation: { ...weather, config: { ...weather.config, actions: [{ order: 0, action: { type: "wait", durationMs: 60_000 } }] } }, runs: [] });
    expect(await screen.findByText("1. Wait")).toBeTruthy();
    expect(screen.getByText("1 minute")).toBeTruthy();
  });

  it("shows a run's result, in the automation's time zone, with the rest behind a toggle", async () => {
    setup();
    expect(await screen.findByText(SUMMARY)).toBeTruthy();
    expect(screen.getByText("Sat, Dec 12, 8:00 AM")).toBeTruthy();
    expect(screen.getByText("0.4s")).toBeTruthy();
    expect(screen.getByText(/Weather data by Open-Meteo.com/)).toBeTruthy();
    expect(screen.queryByText(/"high": 56/)).toBeNull();
    await click("Show details");
    expect(screen.getByText(/"high": 56/)).toBeTruthy();
  });

  it("shows the output itself when there is no summary", async () => {
    setup({ runs: [run({ actions: [action({ output: { high: 56 } })] })] });
    expect(await screen.findByText(/"high": 56/)).toBeTruthy();
  });

  it("shows a post by its room's name, and neither ids nor JSON", async () => {
    const post = { type: "postMessage", room: FAMILY, text: "Good morning", card: { v: 1, blocks: [{ type: "divider" }] } };
    const posted = action({ type: "postMessage", output: { messageId: runId(8) } });
    setup({ automation: { ...weather, config: { ...weather.config, actions: [{ order: 0, name: "message", action: post }] } }, runs: [run({ actions: [posted] })] });
    expect(await screen.findByText("Family, Good morning, a card with 1 block")).toBeTruthy();
    expect(await screen.findByText("Posted the message")).toBeTruthy();
    expect(document.body.textContent).not.toContain(FAMILY);
    expect(document.body.textContent).not.toContain(runId(8));
  });

  it("opens the newest run, and others when asked", async () => {
    const error = 'Couldn\'t find a place called "zzzzqq".';
    const failed = run({
      id: runId(2),
      status: "failed",
      startedAt: "2026-12-11T14:00:00.000Z",
      error: `Action 0 (getForecast) failed: ${error}`,
      actions: [action({ status: "failed", output: null, error })],
    });
    setup({ runs: [run(), failed] });
    await screen.findByText(SUMMARY);
    expect(screen.queryByText(error)).toBeNull();
    await click(/Fri, Dec 11/);
    expect(await screen.findByText(error)).toBeTruthy();
  });

  it("says why a run failed when no action did", async () => {
    setup({ runs: [run({ status: "failed", error: "Invalid automation config: x", actions: [] })] });
    expect(await screen.findByText("Invalid automation config: x")).toBeTruthy();
  });

  it("shows a run's steps in order, from what started it", async () => {
    const trigger = { type: "Core.Schedule.Fired", data: { scheduledAt: "2026-12-12T14:00:00.000Z", manual: true } };
    const waiting = action({ position: 1, type: "wait", status: "running", finishedAt: null, output: null });
    const next = action({ position: 2, status: "pending", startedAt: null, finishedAt: null, output: null });
    setup({ runs: [run({ status: "running", finishedAt: null, trigger, actions: [action(), waiting, next] })] });
    expect(await steps()).toEqual([
      "Started by hand8:00 AM",
      expect.stringMatching(/^Get the forecast0\.4sChicago, Illinois: high 56°/),
      "Waitrunning since 8:00 AM",
      "Get the forecastpending",
    ]);
    expect(screen.getByRole("img", { name: "done" })).toBeTruthy();
  });

  it("puts a failure that belongs to no action before the actions that didn't run", async () => {
    const next = action({ status: "pending", startedAt: null, finishedAt: null, output: null });
    setup({ runs: [run({ status: "failed", error: "Invalid automation config: x", actions: [next] })] });
    expect(await steps()).toEqual(["Started: On a schedule8:00 AM", "Run failedInvalid automation config: x", "Get the forecastpending"]);
  });

  it("shows a failed action's error once, on its step", async () => {
    const failed = action({ status: "failed", output: null, error: "boom" });
    setup({ runs: [run({ status: "failed", error: "Action 0 (getForecast) failed: boom", actions: [failed] })] });
    expect(await steps()).toEqual(["Started: On a schedule8:00 AM", "Get the forecastfailed, 0.4sboom"]);
  });

  it("shows the action a run is on, and looks again every 3 seconds until it ends", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true, now: new Date("2026-12-12T14:00:05.000Z") });
    const waiting = action({ position: 1, type: "wait", status: "running", finishedAt: null, output: null });
    const { server, sent } = setup({ runs: [run({ status: "running", finishedAt: null, actions: [action(), waiting] })] });
    expect(await screen.findByText("running since 8:00 AM")).toBeTruthy();
    const before = sent("GET", "/runs").length;
    await vi.advanceTimersByTimeAsync(3100);
    expect(sent("GET", "/runs").length).toBe(before + 1);

    server.runs = [run()];
    await vi.advanceTimersByTimeAsync(3100);
    await waitFor(() => expect(screen.queryByText("running since 8:00 AM")).toBeNull());
    const settled = sent("GET", "/runs").length;
    await vi.advanceTimersByTimeAsync(10_000);
    expect(sent("GET", "/runs").length).toBe(settled);
  });

  it("Run now sends one request however often it is clicked, then watches for the run for 15 seconds", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { sent } = setup({ runs: [] });
    const button = await screen.findByRole("button", { name: "Run now" });
    expect(await screen.findByText("No runs yet")).toBeTruthy();
    fireEvent.click(button);
    fireEvent.click(button);
    await vi.advanceTimersByTimeAsync(100);
    expect(sent("POST", "/runs")).toHaveLength(1);
    const before = sent("GET", "/runs").length;
    await vi.advanceTimersByTimeAsync(14_000);
    const during = sent("GET", "/runs").length;
    expect(during).toBeGreaterThanOrEqual(before + 4);
    await vi.advanceTimersByTimeAsync(5000);
    const after = sent("GET", "/runs").length;
    await vi.advanceTimersByTimeAsync(10_000);
    expect(sent("GET", "/runs").length).toBe(after);
  });

  it("looks only every 30 seconds at a run that has gone on for 10 minutes", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true, now: new Date("2026-12-12T14:10:01.000Z") });
    const { sent } = setup({ runs: [run({ status: "running", finishedAt: null, actions: [] })] });
    expect(await screen.findByText("running")).toBeTruthy();
    const before = sent("GET", "/runs").length;
    await vi.advanceTimersByTimeAsync(29_000);
    expect(sent("GET", "/runs").length).toBe(before);
    await vi.advanceTimersByTimeAsync(2000);
    expect(sent("GET", "/runs").length).toBe(before + 1);
  });

  it("can be run now while it is off, to try it first", async () => {
    const { sent } = setup({ automation: { ...weather, enabled: false } });
    await click("Run now");
    await waitFor(() => expect(sent("POST", "/runs")).toHaveLength(1));
  });

  it("switches off, once, and shows the server's answer", async () => {
    const { sent } = setup();
    const toggle = await screen.findByRole("switch", { name: "On" });
    fireEvent.click(toggle);
    fireEvent.click(toggle);
    expect(await screen.findByRole("switch", { name: "Off" })).toBeTruthy();
    expect(sent("PATCH").map((r) => r.body)).toEqual([{ enabled: false }]);
  });

  it("stays as it was, and says why, when switching fails", async () => {
    const { server } = setup({ automation: { ...weather, enabled: false } });
    const message = "It couldn't be switched on. Try again in a moment.";
    server.reply = ({ method }) => (method === "PATCH" ? refuse(500, "INTERNAL_ERROR", message) : undefined);
    fireEvent.click(await screen.findByRole("switch", { name: "Off" }));
    expect(await screen.findByText(message)).toBeTruthy();
    expect(screen.getByRole("switch", { name: "Off" })).toBeTruthy();
  });

  it("has no switch and no Run now for someone who can only read", async () => {
    setup({ permissions: ["read:automation@household"] });
    await screen.findByText(SUMMARY);
    expect(screen.queryByRole("switch")).toBeNull();
    expect(screen.queryByRole("button", { name: "Run now" })).toBeNull();
  });

  it("copes with a trigger and action the libraries don't have", async () => {
    setup({
      automation: { ...weather, config: { trigger: { eventType: "Maple.Test.Triggered" }, actions: [{ order: 0, action: { type: "logNote", text: "hello" } }] } },
      runs: [],
    });
    expect(await screen.findByText("Maple.Test.Triggered")).toBeTruthy();
    expect(screen.getByText("1. logNote")).toBeTruthy();
    // Only a schedule can be run by hand.
    expect(screen.queryByRole("button", { name: "Run now" })).toBeNull();
  });

  it("shows a run's trigger and actions by their type when the libraries don't have them", async () => {
    const note = action({ type: "logNote", output: { logged: true } });
    setup({ runs: [run({ trigger: { type: "Maple.Test.Triggered", data: {} }, actions: [note] })] });
    expect(await steps()).toEqual(["Started: Maple.Test.Triggered8:00 AM", expect.stringMatching(/^logNote0\.4s/)]);
  });

  it("offers Retry when the runs can't be loaded, and still shows the automation", async () => {
    const { server } = setup();
    server.reply = ({ path }) => (path.endsWith("/runs") ? refuse(500, "INTERNAL_ERROR", "Something went wrong.") : undefined);
    expect(await screen.findByText("Something went wrong.")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Morning weather" })).toBeTruthy();
    server.reply = () => undefined;
    await click("Retry");
    expect(await screen.findByText(SUMMARY)).toBeTruthy();
  });
});

describe("the list", () => {
  it("shows each automation's state and last run, and opens it", async () => {
    const { location } = renderApp("/automations", ({ path }) => {
      if (path.endsWith("/runs")) return ok([]);
      if (path.endsWith(ID)) return ok(weather);
      return ok([
        { id: ID, name: "Morning weather", enabled: true, lastRun: { status: "failed", startedAt: "2026-12-12T14:00:00.000Z" } },
        { id: runId(9), name: "Quiet", enabled: false, lastRun: null },
      ]);
    });
    const link = await screen.findByRole("link", { name: "Morning weather" });
    expect(screen.getByText("failed")).toBeTruthy();
    expect(screen.getByText("Never run")).toBeTruthy();
    // The list doesn't know each automation's zone, so it says which one this is.
    expect(screen.getByText("Sat, Dec 12, 11:00 PM GMT+9")).toBeTruthy();
    expect(screen.getByText("Off")).toBeTruthy();
    fireEvent.click(link);
    expect(await screen.findByRole("heading", { name: "Morning weather" })).toBeTruthy();
    expect(location()).toBe(`/automations/${ID}`);
  });

  it("offers Retry when it can't be loaded", async () => {
    renderApp("/automations", () => refuse(500, "INTERNAL_ERROR", "Something went wrong."));
    expect(await screen.findByText("Something went wrong.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Retry" })).toBeTruthy();
  });
});
