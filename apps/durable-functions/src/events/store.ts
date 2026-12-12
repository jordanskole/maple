import type { CloudEvent } from "@maple/schema";

/** Where events wait for the timer client (Prior Art read activity blobs). */
export interface EventStore {
  put(event: CloudEvent): Promise<void>;
  /** A household's events stored at or after `since` (and up to `until`, default now). */
  listSince(householdId: string, since: Date, until?: Date): Promise<CloudEvent[]>;
}

/** An EventStore in memory, for tests. Stored time is the event's `time`. */
export function createMemoryEventStore(): EventStore {
  const events: CloudEvent[] = [];
  return {
    async put(event) {
      events.push(event);
    },
    async listSince(householdId, since, until = new Date()) {
      return events.filter((event) => {
        const at = new Date(event.time);
        return event.householdid === householdId && at >= since && at <= until;
      });
    },
  };
}
