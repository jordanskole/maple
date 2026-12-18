import { LocalDurableTestRunner } from "@aws/durable-execution-sdk-js-testing";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { InMemoryRunner } from "../../src/adapters/in-memory/run-context.js";
import { InMemoryRunControl } from "../../src/adapters/in-memory/run-control.js";
import { createDispatcherHandler } from "../../src/adapters/aws-durable/handlers/dispatcher.js";
import { createTimerClientHandler } from "../../src/adapters/aws-durable/handlers/timer-client.js";
import { TEST_REGISTRIES } from "../../src/test-entries.js";
import { createMemoryEventStore } from "../../src/events/store.js";
import { createMemoryHouseholdAccess } from "../../src/household/memory.js";
import { createMemoryInstanceStore } from "../../src/instances/memory-store.js";
import { createMemoryRecorder } from "../../src/records/memory-recorder.js";
import type { DispatcherInput } from "../../src/run/types.js";
import { makeEvent, NOTES, TEST_HOUSEHOLD_ID } from "../fixtures.js";

beforeAll(() => LocalDurableTestRunner.setupTestEnvironment({ skipTime: true }));
afterAll(() => LocalDurableTestRunner.teardownTestEnvironment());

const notes = {
  id: NOTES.definitionId,
  name: NOTES.name,
  enabledAt: "2026-01-01T00:00:00.000Z",
  version: { id: NOTES.versionId, version: 1, config: NOTES.config },
};

describe("dispatcher handler", () => {
  it("starts a reactor run for a matching event, as a durable execution", async () => {
    const instances = createMemoryInstanceStore();
    const control = new InMemoryRunControl({ runner: new InMemoryRunner(), instances, registries: TEST_REGISTRIES, recorder: createMemoryRecorder(), household: () => createMemoryHouseholdAccess() });
    const runner = new LocalDurableTestRunner<DispatcherInput>({
      handlerFunction: createDispatcherHandler(async () => ({ control })),
    });
    const execution = await runner.run({
      payload: { householdId: TEST_HOUSEHOLD_ID, definitions: [notes], events: [makeEvent()] },
    });
    expect(execution.getStatus()).toBe("SUCCEEDED");
    expect(execution.getResult()).toEqual({ started: 1, skipped: 0 });
    expect(await instances.list("done")).toHaveLength(1);
  });
});

describe("timer client handler", () => {
  it("uses the scheduled time of the EventBridge event", async () => {
    const events = createMemoryEventStore();
    await events.put(makeEvent({ time: "2026-12-08T09:55:00.000Z" }));
    const startDispatcher = vi.fn(async () => {});
    const handler = createTimerClientHandler(async () => ({
      loadDefinitions: async () => [{ householdId: TEST_HOUSEHOLD_ID, ...notes }],
      events,
      startDispatcher,
      cursor: { read: async () => null, write: async () => {} },
    }), () => 10);
    expect(await handler({ time: "2026-12-08T10:00:00Z" })).toEqual({ households: 1 });
    expect(startDispatcher).toHaveBeenCalledOnce();
  });
});
