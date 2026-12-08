import type { EventStore } from "./events/store.js";
import { dispatcherExecutionName } from "./run/execution-name.js";
import type { AutomationRef, DispatcherInput } from "./run/types.js";

/** Prior Art's lookback: also read events up to 30 minutes older than where the last tick stopped. */
const LOOKBACK_MS = 30 * 60 * 1000;
/** After a long outage, read at most this far back, so one tick's dispatcher payloads stay small. */
const MAX_CATCH_UP_MS = 24 * 60 * 60 * 1000;

export type HouseholdAutomation = AutomationRef & { householdId: string };

/** Where the last successful tick stopped reading; kept in Postgres. */
export type TimerCursor = { read(): Promise<Date | null>; write(until: Date): Promise<void> };

export type TimerClientDeps = {
  /** Every enabled automation with its highest version. */
  loadDefinitions(): Promise<HouseholdAutomation[]>;
  events: EventStore;
  startDispatcher(executionName: string, input: DispatcherInput): Promise<void>;
  cursor: TimerCursor;
};

/**
 * Prior Art's timer client: on each tick, group enabled automations by household,
 * read each household's new events, and start one dispatcher per household that has any.
 * It reads from where the last successful tick stopped (less the lookback), so a
 * missed or failed tick loses nothing; the position moves only when every household
 * was dispatched. Repeated reads are safe: a run is named by automation and event.
 */
export async function runTimerClient(
  args: { scheduledAt: Date; intervalMinutes: number },
  deps: TimerClientDeps,
): Promise<{ households: number }> {
  const now = args.scheduledAt.getTime();
  const position = (await deps.cursor.read())?.getTime() ?? now - args.intervalMinutes * 60_000;
  const since = new Date(Math.max(position - LOOKBACK_MS, now - MAX_CATCH_UP_MS));

  const byHousehold = new Map<string, AutomationRef[]>();
  for (const { householdId, ...ref } of await deps.loadDefinitions()) {
    byHousehold.set(householdId, [...(byHousehold.get(householdId) ?? []), ref]);
  }

  // Each household separately, so one that fails does not hold up the rest.
  const outcomes = await Promise.allSettled(
    [...byHousehold].map(async ([householdId, definitions]) => {
      const events = await deps.events.listSince(householdId, since, args.scheduledAt);
      if (events.length === 0) return false;
      await deps.startDispatcher(dispatcherExecutionName(householdId, args.scheduledAt), { householdId, definitions, events });
      return true;
    }),
  );

  const households = [...byHousehold.keys()];
  const failures = outcomes.flatMap((outcome, i) =>
    outcome.status === "rejected"
      ? [`household ${households[i]}: ${outcome.reason instanceof Error ? outcome.reason.message : String(outcome.reason)}`]
      : [],
  );
  // Fail the tick so EventBridge retries it; the position stays put, so the next tick reads these events again.
  if (failures.length > 0) throw new Error(`Timer tick failed for ${failures.length} household(s): ${failures.join("; ")}`);

  await deps.cursor.write(args.scheduledAt);
  return { households: outcomes.filter((outcome) => outcome.status === "fulfilled" && outcome.value).length };
}
