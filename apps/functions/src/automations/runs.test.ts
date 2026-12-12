import { ACTION_FINISHED, createRunEvent, RUN_FINISHED, RUN_STARTED, type ActionFinishedData, type CloudEvent, type RunRef } from "@maple/schema";
import { describe, expect, it } from "vitest";
import { toRuns } from "./runs.js";

const ref = (n: number): RunRef => ({
  householdId: "0190a000-0000-7000-8000-000000000001",
  automationId: "0190a000-0000-7000-8000-000000000002",
  runId: `0190a000-0000-7000-8000-00000000010${n}`,
});
const at = (second: number) => `2026-12-12T14:00:0${second}.000Z`;
const THREE = { actions: ["getForecast", "wait", "getForecast"].map((type, order) => ({ order, action: { type } })) };
const trigger = { scheduledAt: at(0), manual: false };

const started = (run: RunRef, config: unknown = THREE): CloudEvent =>
  createRunEvent(run, 0, at(0), RUN_STARTED, { name: "x", version: 1, config, eventId: "e", eventSource: "/s", eventType: "Core.Schedule.Fired", eventData: trigger });
const action = (run: RunRef, position: number, data: Partial<ActionFinishedData> = {}): CloudEvent =>
  createRunEvent(run, position + 1, at(position + 1), ACTION_FINISHED, {
    position,
    actionType: THREE.actions[position]!.action.type,
    status: "done",
    startedAt: at(position),
    output: { n: position },
    error: null,
    ...data,
  });
const NOW = new Date("2026-12-12T14:10:00.000Z");
const statuses = (status: "running" | "done" | "failed", error: string | null = null, secondsAgo = 300) =>
  new Map([[ref(1).runId, { status, error, updatedAt: new Date(NOW.getTime() - secondsAgo * 1000) }]]);

describe("toRuns", () => {
  it("puts a finished run together from its records", () => {
    const events = [started(ref(1)), ...[0, 1, 2].map((n) => action(ref(1), n)), createRunEvent(ref(1), 4, at(4), RUN_FINISHED, { status: "done", error: null })];
    expect(toRuns(events, statuses("done"), NOW)).toEqual([
      {
        id: ref(1).runId,
        status: "done",
        startedAt: at(0),
        finishedAt: at(4),
        error: null,
        trigger: { type: "Core.Schedule.Fired", data: trigger },
        actions: THREE.actions.map(({ order, action: { type } }) => ({
          position: order,
          type,
          status: "done",
          startedAt: at(order),
          finishedAt: at(order + 1),
          output: { n: order },
          error: null,
        })),
      },
    ]);
  });

  it("shows the action a run is on, and those still to come", () => {
    const [run] = toRuns([started(ref(1)), action(ref(1), 0)], statuses("running"), NOW);
    expect(run).toMatchObject({ status: "running", finishedAt: null });
    expect(run!.actions.map((a) => [a.type, a.status, a.startedAt])).toEqual([
      ["getForecast", "done", at(0)],
      ["wait", "running", at(1)],
      ["getForecast", "pending", null],
    ]);
  });

  it("believes the instance when the last records are missing", () => {
    const [run] = toRuns([started(ref(1)), action(ref(1), 0)], statuses("failed", "boom"), NOW);
    expect(run).toMatchObject({ status: "failed", error: "boom", finishedAt: null });
    expect(run!.actions.map((a) => a.status)).toEqual(["done", "pending", "pending"]);
  });

  it("is still running just after its instance finished, until its last record is written", () => {
    const one = { actions: THREE.actions.slice(0, 1) };
    const end = (status: "done" | "failed") => createRunEvent(ref(1), 2, at(2), RUN_FINISHED, { status, error: null });
    const statusesOf = (events: CloudEvent[], instance: ReturnType<typeof statuses>) => {
      const [run] = toRuns(events, instance, NOW);
      return [run!.status, run!.error, ...run!.actions.map((a) => a.status)];
    };
    // The page stops asking once a run has finished, so "done" without its results would stay that way.
    expect(statusesOf([started(ref(1), one)], statuses("done", null, 1))).toEqual(["running", null, "running"]);
    expect(statusesOf([started(ref(1), one), action(ref(1), 0)], statuses("done", null, 1))).toEqual(["running", null, "done"]);
    expect(statusesOf([started(ref(1), one), action(ref(1), 0), end("done")], statuses("done", null, 1))).toEqual(["done", null, "done"]);
    // A failed action is the last one: nothing after it is running.
    expect(statusesOf([started(ref(1)), action(ref(1), 0, { status: "failed", error: "boom" })], statuses("failed", "boom", 1))).toEqual([
      "running",
      null,
      "failed",
      "pending",
      "pending",
    ]);
  });

  it("shows every action of a done run as done, even one whose record is missing", () => {
    const [run] = toRuns([started(ref(1)), action(ref(1), 0)], statuses("done"), NOW);
    expect(run!.actions.map((a) => [a.status, a.output])).toEqual([
      ["done", { n: 0 }],
      ["done", null],
      ["done", null],
    ]);
  });

  it("still shows a run whose instance is gone, from its last record", () => {
    const end = createRunEvent(ref(1), 1, at(1), RUN_FINISHED, { status: "failed", error: "bad config" });
    expect(toRuns([started(ref(1)), end], new Map(), NOW)[0]).toMatchObject({ status: "failed", error: "bad config" });
  });

  it("leaves out a run with no start record, and keeps the others in order", () => {
    const events = [started(ref(3)), action(ref(2), 0), started(ref(1))];
    expect(toRuns(events, new Map(), NOW).map((run) => run.id)).toEqual([ref(3).runId, ref(1).runId]);
  });

  it.each([null, {}, { actions: "none" }])("lists no actions when the config was %j", (config) => {
    expect(toRuns([started(ref(1), config)], statuses("failed"), NOW)[0]!.actions).toEqual([]);
  });
});
