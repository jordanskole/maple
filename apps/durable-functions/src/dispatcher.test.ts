import { describe, expect, it } from "vitest";
import { makeEvent, NOTES, TEST_HOUSEHOLD_ID, WAIT_SHORT } from "../test/fixtures.js";
import { InMemoryRunner } from "./adapters/in-memory/run-context.js";
import { InMemoryRunControl } from "./adapters/in-memory/run-control.js";
import { defaultActionHandlers } from "./actions/handlers.js";
import { runDispatcher, matchEvents } from "./dispatcher.js";
import { createMemoryInstanceStore } from "./instances/memory-store.js";
import type { AutomationRef, DispatcherInput } from "./run/types.js";

const ref = (automation: typeof NOTES, eventType?: string): AutomationRef => ({
  id: automation.definitionId,
  name: automation.name,
  version: {
    id: automation.versionId,
    version: 1,
    config: { ...automation.config, trigger: { eventType: eventType ?? automation.config.trigger.eventType } },
  },
});

function setup() {
  const runner = new InMemoryRunner();
  const instances = createMemoryInstanceStore();
  const control = new InMemoryRunControl({ runner, instances, actions: defaultActionHandlers });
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
