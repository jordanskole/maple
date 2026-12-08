import { describe, expect, it, vi } from "vitest";
import { makeEvent, NOTES } from "../test/fixtures.js";
import { createMemoryEventStore } from "./events/store.js";
import { dispatcherExecutionName } from "./run/execution-name.js";
import { runTimerClient } from "./timer-client.js";

const householdA = "01a252f3-3600-7000-8000-00000000000a";
const householdB = "01a252f3-3600-7000-8000-00000000000b";
const noCursor = { read: async () => null, write: async () => {} };
const definition = (householdId: string) => ({
  householdId,
  id: NOTES.definitionId,
  name: NOTES.name,
  enabledAt: "2026-01-01T00:00:00.000Z",
  version: { id: NOTES.versionId, version: 1, config: NOTES.config },
});

describe("runTimerClient", () => {
  it("with no saved position, reads events since the last tick minus the 30-minute lookback", async () => {
    const events = createMemoryEventStore();
    const listSince = vi.spyOn(events, "listSince");
    await runTimerClient(
      { scheduledAt: new Date("2026-12-08T10:00:00Z"), intervalMinutes: 10 },
      { loadDefinitions: async () => [definition(householdA)], events, startDispatcher: async () => {}, cursor: noCursor },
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
      { loadDefinitions: async () => [definition(householdA), definition(householdB)], events, startDispatcher, cursor: noCursor },
    );
    expect(result).toEqual({ households: 1 });
    expect(startDispatcher).toHaveBeenCalledTimes(1);
    expect(startDispatcher).toHaveBeenCalledWith(dispatcherExecutionName(householdA, scheduledAt), {
      householdId: householdA,
      definitions: [definition(householdA)].map(({ householdId: _h, ...ref }) => ref),
      events: [event],
    });
  });

  describe("reading from the saved position", () => {
    const scheduledAt = new Date("2026-12-08T10:00:00Z");
    const memoryCursor = (position: Date | null) => {
      const writes: Date[] = [];
      return { writes, read: async () => position, write: async (until: Date) => void writes.push(until) };
    };

    it("reads from the saved position, less the lookback, and saves the tick's time after", async () => {
      const events = createMemoryEventStore();
      const listSince = vi.spyOn(events, "listSince");
      const cursor = memoryCursor(new Date("2026-12-08T08:00:00Z"));
      await runTimerClient(
        { scheduledAt, intervalMinutes: 10 },
        { loadDefinitions: async () => [definition(householdA)], events, startDispatcher: async () => {}, cursor },
      );
      expect(listSince).toHaveBeenCalledWith(householdA, new Date("2026-12-08T07:30:00Z"), scheduledAt);
      expect(cursor.writes).toEqual([scheduledAt]);
    });

    it("reads at most 24 hours back after a long outage", async () => {
      const events = createMemoryEventStore();
      const listSince = vi.spyOn(events, "listSince");
      const cursor = memoryCursor(new Date("2026-12-01T00:00:00Z"));
      await runTimerClient(
        { scheduledAt, intervalMinutes: 10 },
        { loadDefinitions: async () => [definition(householdA)], events, startDispatcher: async () => {}, cursor },
      );
      expect(listSince).toHaveBeenCalledWith(householdA, new Date("2026-12-07T10:00:00Z"), scheduledAt);
    });

    it("starts every other household when one fails, then fails the tick without moving the position", async () => {
      const events = createMemoryEventStore();
      await events.put(makeEvent({ householdId: householdA, occurredAt: "2026-12-08T09:55:00.000Z" }));
      await events.put(makeEvent({ householdId: householdB, occurredAt: "2026-12-08T09:55:00.000Z" }));
      const started: string[] = [];
      const cursor = memoryCursor(null);
      const tick = runTimerClient(
        { scheduledAt, intervalMinutes: 10 },
        {
          loadDefinitions: async () => [definition(householdA), definition(householdB)],
          events,
          cursor,
          startDispatcher: async (_name, input) => {
            if (input.householdId === householdA) throw new Error("payload too big");
            started.push(input.householdId);
          },
        },
      );
      await expect(tick).rejects.toThrow(`household ${householdA}: payload too big`);
      expect(started).toEqual([householdB]);
      expect(cursor.writes).toEqual([]);
    });
  });
});
