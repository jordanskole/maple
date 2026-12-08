import type { StoredEvent } from "@maple/schema";

/** Where events wait for the timer client (Prior Art read activity blobs). */
export interface EventStore {
  put(event: StoredEvent): Promise<void>;
  /** A household's events stored at or after `since` (and up to `until`, default now). */
  listSince(householdId: string, since: Date, until?: Date): Promise<StoredEvent[]>;
}

/** An EventStore in memory, for tests. Stored time is the event's `occurredAt`. */
export function createMemoryEventStore(): EventStore {
  const events: StoredEvent[] = [];
  return {
    async put(event) {
      events.push(event);
    },
    async listSince(householdId, since, until = new Date()) {
      return events.filter((event) => {
        const at = new Date(event.occurredAt);
        return event.householdId === householdId && at >= since && at <= until;
      });
    },
  };
}
