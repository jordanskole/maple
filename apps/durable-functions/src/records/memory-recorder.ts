import type { CloudEvent } from "@maple/schema";
import type { RunRecorder } from "./recorder.js";

/** Keeps records in memory, for tests. A repeated record is kept twice, so tests can notice. */
export function createMemoryRecorder(): RunRecorder & { events: CloudEvent[] } {
  const events: CloudEvent[] = [];
  return { events, append: async (event) => void events.push(event) };
}
