import { createRunEvent, type CloudEvent, type RunRef } from "@maple/schema";
import type { RunContext } from "../run/types.js";

/** Where a run's records go. `runStartedAt` decides which folder they share. */
export type RunRecorder = { append(event: CloudEvent, runStartedAt: string): Promise<void> };

type RecordType = Parameters<typeof createRunEvent>[3];

/**
 * One run's log. Each record is its own step, so retrying a write never repeats an
 * action. A record that can't be written is counted, not thrown: the automation
 * matters more than its log, and the reactor reports the gap at the end.
 */
export async function openRunLog(ctx: RunContext, recorder: RunRecorder, ref: RunRef) {
  const startedAt = await ctx.step("run-start-time", async () => new Date().toISOString());
  let sequence = 0;
  let lost = 0;
  /** When the last record was written; null if that failed. */
  let lastWrittenAt: string | null = null;

  return {
    async append<T extends RecordType>(type: T, data: Parameters<typeof createRunEvent<T>>[4]): Promise<void> {
      const n = sequence++;
      try {
        lastWrittenAt = await ctx.step(`record-${String(n).padStart(6, "0")}`, async () => {
          const time = n === 0 ? startedAt : new Date().toISOString();
          await recorder.append(createRunEvent(ref, n, time, type, data), startedAt);
          return time;
        });
      } catch (error) {
        console.error(`[run-log] record ${n} of run ${ref.runId} was not written:`, error);
        lost += 1;
        lastWrittenAt = null;
      }
    },
    lastWrittenAt: () => lastWrittenAt,
    lost: () => lost,
  };
}
