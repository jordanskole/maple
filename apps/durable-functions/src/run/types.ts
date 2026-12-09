import type { AutomationInstanceStatus, StoredEvent } from "@maple/schema";

/**
 * What the reactor and dispatcher may use inside a run. Every side effect, clock
 * read or id goes through `step`; code outside a step must be deterministic,
 * because an adapter may rebuild a run by replaying it.
 */
export interface RunContext {
  /** This run's own id, the same on every replay and retry of it, and different for any other run. */
  readonly runId: string;
  /** Run `fn` once, save its result, and return the saved result on replay. Retried by the adapter's policy. */
  step<T>(name: string, fn: () => Promise<T>): Promise<T>;
  /** Suspend the run for at least `durationMs`. */
  wait(name: string, durationMs: number): Promise<void>;
}

/** One automation, with the version a run is pinned to. */
export type AutomationRef = {
  id: string;
  name: string;
  /** ISO time the automation was enabled; it runs only on events at or after it. */
  enabledAt: string;
  version: { id: string; version: number; config: unknown };
};

/** Input to one reactor run: the pinned version and the event that triggered it. */
export type ReactorInput = {
  householdId: string;
  definition: { id: string; name: string };
  version: AutomationRef["version"];
  event: StoredEvent;
};

/** `duplicate` when another run already owns this automation and event, and this one did nothing. */
export type ReactorResult = { instanceId: string; status: AutomationInstanceStatus; duplicate?: true };

/** Input to one dispatcher run: a household's enabled automations and its new events. */
export type DispatcherInput = {
  householdId: string;
  definitions: AutomationRef[];
  events: StoredEvent[];
};

export type RunStatus = "running" | "done" | "failed";

export type RunSummary = { executionName: string; status: RunStatus; startedAt: string };

/** What the router and chat may use, outside a run. */
export interface RunControl {
  /** Start a reactor run. `started: false` means a run with this name already exists; `true` is best effort (see startNamedExecution). */
  start(executionName: string, input: ReactorInput): Promise<{ started: boolean }>;
  list(filter?: { status?: RunStatus }): Promise<RunSummary[]>;
  getSnapshot(instanceId: string): Promise<{ status: AutomationInstanceStatus; snapshot: unknown; error: string | null } | null>;
}
