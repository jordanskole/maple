import type { AutomationInstanceStatus } from "@maple/schema";

export type InstanceKey = {
  definitionId: string;
  /** The version the run is pinned to; not part of the key. */
  versionId: string;
  householdId: string;
  triggerEventId: string;
  executionName: string;
  /** The run asking; it owns the instance only if it created it. */
  runId: string;
};

export type LoadedInstance = { id: string; snapshot: unknown | null; status: AutomationInstanceStatus; owner: boolean };

export type InstanceRow = { id: string; executionName: string; status: AutomationInstanceStatus; createdAt: Date };

/** Where each run's XState snapshot is kept between machine steps (Prior Art's AutomationInstance). */
export interface InstanceStore {
  /**
   * The instance for this automation and event, created with no snapshot if new.
   * `owner` is true only for the run that created it, so a second run can stop.
   */
  loadOrCreate(key: InstanceKey): Promise<LoadedInstance>;
  /** `snapshot` is an XState persisted snapshot, or null if the machine never ran; `error` says why a run failed. */
  save(id: string, snapshot: unknown | null, status: AutomationInstanceStatus, error?: string | null): Promise<void>;
  get(id: string): Promise<{ status: AutomationInstanceStatus; snapshot: unknown | null; error: string | null } | null>;
  list(status?: AutomationInstanceStatus): Promise<InstanceRow[]>;
  /** Whether the instance's automation is switched on now. */
  isEnabled(id: string): Promise<boolean>;
}
