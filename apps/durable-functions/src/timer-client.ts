import type { EventStore } from "./events/store.js";
import { dispatcherExecutionName } from "./run/execution-name.js";
import type { AutomationRef, DispatcherInput } from "./run/types.js";

/** Prior Art's lookback: also read events up to 30 minutes older than the last tick. */
const LOOKBACK_MS = 30 * 60 * 1000;

export type HouseholdAutomation = AutomationRef & { householdId: string };

export type TimerClientDeps = {
  /** Every enabled automation with its highest version. */
  loadDefinitions(): Promise<HouseholdAutomation[]>;
  events: EventStore;
  startDispatcher(executionName: string, input: DispatcherInput): Promise<void>;
};

/**
 * Prior Art's timer client: on each tick, group enabled automations by household,
 * read each household's new events, and start one dispatcher per household that has any.
 */
export async function runTimerClient(
  args: { scheduledAt: Date; intervalMinutes: number },
  deps: TimerClientDeps,
): Promise<{ households: number }> {
  const since = new Date(args.scheduledAt.getTime() - args.intervalMinutes * 60_000 - LOOKBACK_MS);

  const byHousehold = new Map<string, AutomationRef[]>();
  for (const { householdId, ...ref } of await deps.loadDefinitions()) {
    byHousehold.set(householdId, [...(byHousehold.get(householdId) ?? []), ref]);
  }

  let households = 0;
  for (const [householdId, definitions] of byHousehold) {
    const events = await deps.events.listSince(householdId, since, args.scheduledAt);
    if (events.length === 0) continue;
    await deps.startDispatcher(dispatcherExecutionName(householdId, args.scheduledAt), { householdId, definitions, events });
    households += 1;
  }
  return { households };
}
