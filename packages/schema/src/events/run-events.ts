import { z } from "zod";
import { createEvent, type CloudEvent } from "./cloud-event.js";

// The run log: one CloudEvent when a run starts, one after each action, one when it
// ends. These are stored for good, so fields are only ever added to their `data`.
export const RUN_STARTED = "Automation.Run.Started";
export const ACTION_FINISHED = "Automation.Action.Finished";
export const RUN_FINISHED = "Automation.Run.Finished";

const OutcomeSchema = z.enum(["done", "failed"]);

/** The automation as it was then, and the event that set it off. `config` may be invalid: that run is logged too. */
export const RunStartedDataSchema = z.object({
  name: z.string(),
  version: z.number().int(),
  config: z.unknown(),
  eventId: z.string(),
  eventSource: z.string(),
  eventType: z.string(),
  eventData: z.unknown(),
});
export type RunStartedData = z.infer<typeof RunStartedDataSchema>;

export const ActionFinishedDataSchema = z.object({
  /** The action's place in the automation, from 0. */
  position: z.number().int().min(0),
  actionType: z.string(),
  status: OutcomeSchema,
  /** When the previous record was written; null when that failed. */
  startedAt: z.iso.datetime().nullable(),
  output: z.unknown(),
  error: z.string().nullable(),
});
export type ActionFinishedData = z.infer<typeof ActionFinishedDataSchema>;

export const RunFinishedDataSchema = z.object({ status: OutcomeSchema, error: z.string().nullable() });
export type RunFinishedData = z.infer<typeof RunFinishedDataSchema>;

export type RunRef = { householdId: string; automationId: string; runId: string };

type RunEventData = {
  [RUN_STARTED]: RunStartedData;
  [ACTION_FINISHED]: ActionFinishedData;
  [RUN_FINISHED]: RunFinishedData;
};

const MAX_OUTPUT_BYTES = 32 * 1024;

function loggable(output: unknown): unknown {
  const bytes = new TextEncoder().encode(JSON.stringify(output) ?? "").length;
  return bytes > MAX_OUTPUT_BYTES ? { omitted: `Result was ${Math.round(bytes / 1024)} KB, too large to log` } : output;
}

/** The run's record number `sequence`, counting from 0. The same run and number always give the same id. */
export function createRunEvent<T extends keyof RunEventData>(
  { householdId, automationId, runId }: RunRef,
  sequence: number,
  time: string,
  type: T,
  data: RunEventData[T],
): CloudEvent {
  const padded = String(sequence).padStart(6, "0");
  return createEvent({
    id: `${runId}-${padded}`,
    source: `/households/${householdId}/automations/${automationId}/runs/${runId}`,
    type,
    subject: runId,
    time,
    householdid: householdId,
    automationid: automationId,
    sequence: padded,
    data: "output" in data ? { ...data, output: loggable(data.output) } : data,
  });
}
