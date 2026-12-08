import { describe, expect, it, vi } from "vitest";
import { makeEvent, NOTES } from "../test/fixtures.js";
import { createMemoryEventStore } from "./events/store.js";
import { dispatcherExecutionName } from "./run/execution-name.js";
import { runTimerClient } from "./timer-client.js";

const householdA = "01a252f3-3600-7000-8000-00000000000a";
const householdB = "01a252f3-3600-7000-8000-00000000000b";
const definition = (householdId: string) => ({
  householdId,
  id: NOTES.definitionId,
  name: NOTES.name,
  enabledAt: "2026-01-01T00:00:00.000Z",
  version: { id: NOTES.versionId, version: 1, config: NOTES.config },
});

describe("runTimerClient", () => {
  it("reads events since the last tick minus the 30-minute lookback", async () => {
    const events = createMemoryEventStore();
    const listSince = vi.spyOn(events, "listSince");
    await runTimerClient(
      { scheduledAt: new Date("2026-12-08T10:00:00Z"), intervalMinutes: 10 },
      { loadDefinitions: async () => [definition(householdA)], events, startDispatcher: async () => {} },
    );
    expect(listSince).toHaveBeenCalledWith(householdA, new Date("2026-12-08T09:20:00Z"), new Date("2026-12-08T10:00:00Z"));
  });

  it("starts one dispatcher per household that has new events", async () => {
    const events = createMemoryEventStore();
    const event = makeEvent({ householdId: householdA, occurredAt: "2026-12-08T09:55:00.000Z" });
    await events.put(event);
    const startDispatcher = vi.fn(async () => {});
    const scheduledAt = new Date("2026-12-08T10:00:00Z");
    const result = await runTimerClient(
      { scheduledAt, intervalMinutes: 10 },
      { loadDefinitions: async () => [definition(householdA), definition(householdB)], events, startDispatcher },
    );
    expect(result).toEqual({ households: 1 });
    expect(startDispatcher).toHaveBeenCalledTimes(1);
    expect(startDispatcher).toHaveBeenCalledWith(dispatcherExecutionName(householdA, scheduledAt), {
      householdId: householdA,
      definitions: [definition(householdA)].map(({ householdId: _h, ...ref }) => ref),
      events: [event],
    });
  });
});
