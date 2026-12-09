import {
  createAutomationMachine,
  type AutomationConfig,
  type AutomationInstanceStatus,
  type AutomationMachineEvent,
} from "@maple/schema";
import { createActor, type Snapshot } from "xstate";

export type RunMachineResult = { snapshot: unknown; stateName: string; status: AutomationInstanceStatus };

/**
 * The only place XState runs (Prior Art's rule). Ephemeral actor: built from the
 * config, restored from the snapshot, fed one event, snapshotted, stopped.
 */
export function runMachine(args: {
  config: AutomationConfig;
  snapshot: unknown | null;
  event: AutomationMachineEvent;
}): RunMachineResult {
  const machine = createAutomationMachine(args.config);
  const actor = createActor(machine, {
    snapshot: (args.snapshot ?? undefined) as Snapshot<unknown> | undefined as never,
  });
  actor.start();
  actor.send(args.event);
  const current = actor.getSnapshot();
  const stateName = String(current.value);
  const snapshot = JSON.parse(JSON.stringify(actor.getPersistedSnapshot())) as unknown;
  actor.stop();
  const status: AutomationInstanceStatus =
    stateName === "failed" ? "failed" : current.status === "done" ? "done" : "running";
  return { snapshot, stateName, status };
}
