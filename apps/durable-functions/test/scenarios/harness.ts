import type { CloudEvent } from "@maple/schema";
import type { ReactorInput } from "../../src/run/types.js";

export type ScenarioRun = {
  executionName: string;
  status: "SUCCEEDED" | "FAILED";
  error?: string;
  instanceId?: string;
  /** The run's records, where the harness can read them. */
  records?: CloudEvent[];
};

/** One way of running the reactor: in memory, on the SDK's local runner, or deployed. */
export interface ScenarioHarness {
  name: string;
  startReactor(input: ReactorInput): Promise<ScenarioRun>;
  /** Start the same execution name twice (only where the platform deduplicates names). */
  startTwice?(input: ReactorInput): Promise<{ firstStarted: boolean; secondStarted: boolean; instanceCount: number }>;
  getSnapshot(instanceId: string): Promise<{ status: string; snapshot: unknown } | null>;
  /** Start a run that waits an hour and check it is listed as running. */
  startWaitingAndList?(input: ReactorInput): Promise<{ listed: boolean; status: string }>;
  /** Interrupt a run part-way, resume it, and count how often logNote ran. */
  interruptAndResume?(input: ReactorInput): Promise<{ status: string; logNoteCalls: number }>;
}
