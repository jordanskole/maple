import { describe, expect, it } from "vitest";
import { ACTION_FINISHED, ActionFinishedDataSchema, createRunEvent, RUN_FINISHED, RUN_STARTED, RunFinishedDataSchema, RunStartedDataSchema } from "./run-events.js";

const ref = {
  householdId: "0190a000-0000-7000-8000-000000000001",
  automationId: "0190a000-0000-7000-8000-000000000002",
  runId: "0190a000-0000-7000-8000-000000000003",
};
const time = "2026-12-12T14:00:00.000Z";
const finished = { position: 0, actionType: "getForecast", status: "done" as const, startedAt: time, output: { high: 56 }, error: null };

describe("createRunEvent", () => {
  it("is a CloudEvent about one run, numbered so the records sort", () => {
    expect(createRunEvent(ref, 2, time, RUN_FINISHED, { status: "done", error: null })).toEqual({
      specversion: "1.0",
      id: `${ref.runId}-000002`,
      source: `/households/${ref.householdId}/automations/${ref.automationId}/runs/${ref.runId}`,
      type: "Automation.Run.Finished",
      subject: ref.runId,
      time,
      datacontenttype: "application/json",
      scope: "household",
      householdid: ref.householdId,
      automationid: ref.automationId,
      sequence: "000002",
      data: { status: "done", error: null },
    });
  });

  it("keeps an ordinary output", () => {
    expect(createRunEvent(ref, 1, time, ACTION_FINISHED, finished).data).toEqual(finished);
  });

  it("replaces an output too large to log with a note of its size", () => {
    const event = createRunEvent(ref, 1, time, ACTION_FINISHED, { ...finished, output: "x".repeat(40 * 1024) });
    expect(event.data).toEqual({ ...finished, output: { omitted: "40 KB, too large to log" } });
  });
});

describe("what a record leaves out", () => {
  const started = { name: "x", version: 1, config: { a: 1 }, eventId: "e", eventSource: "/s", eventType: "Core.Schedule.Fired", eventData: {} };

  it("a trigger's data too large to log, but never the config, which says what the run was", () => {
    const big = "x".repeat(40 * 1024);
    const event = createRunEvent(ref, 0, time, RUN_STARTED, { ...started, config: { big }, eventData: big });
    expect(event.data).toEqual({ ...started, config: { big }, eventData: { omitted: "40 KB, too large to log" } });
  });

  it("the end of a very long error", () => {
    const long = "x".repeat(5000);
    const cut = `${"x".repeat(2000)}…`;
    expect(createRunEvent(ref, 1, time, ACTION_FINISHED, { ...finished, error: long }).data).toMatchObject({ error: cut });
    expect(createRunEvent(ref, 2, time, RUN_FINISHED, { status: "failed", error: long }).data).toEqual({ status: "failed", error: cut });
  });
});

describe("the data of each record", () => {
  it("parses", () => {
    const started = { name: "Morning weather", version: 1, config: {}, eventId: "e", eventSource: "/s", eventType: "Core.Schedule.Fired", eventData: {} };
    expect(RunStartedDataSchema.parse(started)).toEqual(started);
    expect(ActionFinishedDataSchema.parse(finished)).toEqual(finished);
    expect(RunFinishedDataSchema.parse({ status: "failed", error: "boom" })).toEqual({ status: "failed", error: "boom" });
    expect([RUN_STARTED, ACTION_FINISHED, RUN_FINISHED]).toEqual(["Automation.Run.Started", "Automation.Action.Finished", "Automation.Run.Finished"]);
  });
});
