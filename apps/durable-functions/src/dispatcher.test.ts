import { describe, expect, it } from "vitest";
import { makeEvent, NOTES, TEST_HOUSEHOLD_ID, WAIT_SHORT } from "../test/fixtures.js";
import { InMemoryRunner } from "./adapters/in-memory/run-context.js";
import { InMemoryRunControl } from "./adapters/in-memory/run-control.js";
import { runDispatcher, matchEvents } from "./dispatcher.js";
import { createMemoryHouseholdAccess } from "./household/memory.js";
import { createMemoryInstanceStore } from "./instances/memory-store.js";
import type { AutomationRef, DispatcherInput } from "./run/types.js";
import { createMemoryRecorder } from "./records/memory-recorder.js";
import { TEST_REGISTRIES } from "./test-entries.js";

const ref = (automation: typeof NOTES, eventType?: string): AutomationRef => ({
  id: automation.definitionId,
  name: automation.name,
  enabledAt: "2026-01-01T00:00:00.000Z",
  version: {
    id: automation.versionId,
    version: 1,
    config: { ...automation.config, trigger: { eventType: eventType ?? automation.config.trigger.eventType } },
  },
});

function setup() {
  const runner = new InMemoryRunner();
  const instances = createMemoryInstanceStore();
  const control = new InMemoryRunControl({ runner, instances, registries: TEST_REGISTRIES, recorder: createMemoryRecorder(), household: () => createMemoryHouseholdAccess() });
  return { runner, instances, control };
}

describe("matchEvents", () => {
  it("pairs each event with the automations whose trigger is its type", () => {
    const event = makeEvent();
    const matches = matchEvents([ref(NOTES), ref(WAIT_SHORT, "Other.Thing.Happened")], [event]);
    expect(matches).toHaveLength(1);
    expect(matches[0]).toMatchObject({ householdId: TEST_HOUSEHOLD_ID, definition: { id: NOTES.definitionId }, event });
  });
});

describe("matching only events after the automation was enabled", () => {
  it("skips events that happened before enabledAt", () => {
    const automation = { ...ref(NOTES), enabledAt: "2026-12-08T10:00:00.000Z" };
    const before = makeEvent({ time: "2026-12-08T09:59:59.999Z" });
    const after = makeEvent({ time: "2026-12-08T10:00:00.000Z" });
    expect(matchEvents([automation], [before, after]).map((match) => match.event.id)).toEqual([after.id]);
  });
});

describe("naming reactor runs", () => {
  it("names a run by automation and event, so a new version of the automation does not re-run an event", async () => {
    const event = makeEvent();
    const names: string[] = [];
    const control = { start: async (name: string) => (names.push(name), { started: true }) };
    const v1 = ref(NOTES);
    const v2 = { ...v1, version: { ...v1.version, id: "01a252f3-3501-7000-8000-0000000000ff", version: 2 } };
    const runner = new InMemoryRunner();
    for (const [n, definition] of [v1, v2].entries()) {
      await runner.run(`d${n}`, (ctx) => runDispatcher(ctx, { householdId: TEST_HOUSEHOLD_ID, definitions: [definition], events: [event] }, { control }));
    }
    expect(names).toHaveLength(2);
    expect(names[0]).toBe(names[1]);
  });
});

describe("runDispatcher", () => {
  it("starts one reactor run per matching automation and event", async () => {
    const { runner, control } = setup();
    const input: DispatcherInput = {
      householdId: TEST_HOUSEHOLD_ID,
      definitions: [ref(NOTES), ref(WAIT_SHORT, "Other.Thing.Happened")],
      events: [makeEvent()],
    };
    const run = await runner.run("d1", (ctx) => runDispatcher(ctx, input, { control }));
    expect(run.result).toEqual({ started: 1, skipped: 0 });
  });

  it("starts nothing, and succeeds, when no automation matches", async () => {
    const { runner, control } = setup();
    const input: DispatcherInput = {
      householdId: TEST_HOUSEHOLD_ID,
      definitions: [ref(NOTES)],
      events: [makeEvent({ type: "Maple.Test.Ignored" })],
    };
    const run = await runner.run("d2", (ctx) => runDispatcher(ctx, input, { control }));
    expect(run).toMatchObject({ status: "SUCCEEDED", result: { started: 0, skipped: 0 } });
  });

  it("skips an event already dispatched on an earlier tick", async () => {
    const { runner, control, instances } = setup();
    const input: DispatcherInput = { householdId: TEST_HOUSEHOLD_ID, definitions: [ref(NOTES)], events: [makeEvent()] };
    await runner.run("tick-1", (ctx) => runDispatcher(ctx, input, { control }));
    const second = await runner.run("tick-2", (ctx) => runDispatcher(ctx, input, { control }));
    expect(second.result).toEqual({ started: 0, skipped: 1 });
    expect(await instances.list()).toHaveLength(1);
  });
});
