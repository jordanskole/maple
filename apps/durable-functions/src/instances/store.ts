import type { AutomationInstanceStatus } from "@maple/schema";

export type InstanceKey = {
  versionId: string;
  householdId: string;
  triggerEventId: string;
  executionName: string;
};

export type LoadedInstance = { id: string; snapshot: unknown | null; status: AutomationInstanceStatus };

export type InstanceRow = { id: string; executionName: string; status: AutomationInstanceStatus; createdAt: Date };

/** Where each run's XState snapshot is kept between machine steps (Prior Art's AutomationInstance). */
export interface InstanceStore {
  /** The instance for this version and event, created with no snapshot if new. */
  loadOrCreate(key: InstanceKey): Promise<LoadedInstance>;
  save(id: string, snapshot: unknown, status: AutomationInstanceStatus): Promise<void>;
  get(id: string): Promise<{ status: AutomationInstanceStatus; snapshot: unknown } | null>;
  list(status?: AutomationInstanceStatus): Promise<InstanceRow[]>;
}
