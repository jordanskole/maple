import { scheduleFired } from "@maple/library";
import { createEvent } from "@maple/schema";
import { z } from "zod";
import { reactorExecutionName } from "./run/execution-name.js";
import type { AutomationRef, ReactorInput } from "./run/types.js";

/** From EventBridge Scheduler (`scheduledAt`), or "Run now" in the app (`manualRunId`). */
export const StarterInputSchema = z.union([
  z.object({ automationId: z.uuid(), scheduledAt: z.iso.datetime() }),
  z.object({ automationId: z.uuid(), manualRunId: z.uuid() }),
]);
export type StarterInput = z.infer<typeof StarterInputSchema>;

export type StartableAutomation = Omit<AutomationRef, "enabledAt"> & { householdId: string; enabled: boolean };

export type StarterDeps = {
  loadAutomation(id: string): Promise<StartableAutomation | null>;
  startRun(executionName: string, input: ReactorInput): Promise<unknown>;
  now(): Date;
};

const ScheduledConfigSchema = z.object({ trigger: z.object({ eventType: z.literal(scheduleFired.type) }) });

/**
 * Start one run of one automation. The database decides, not the schedule: a
 * schedule left behind does nothing once its automation is gone, off or on another
 * trigger. The time itself is not compared: saving a new one replaces the schedule.
 * Started by hand, an automation runs even while it is off, so it can be tried first.
 */
export async function runStarter(input: StarterInput, deps: StarterDeps): Promise<{ started: boolean }> {
  const request = StarterInputSchema.parse(input);
  const manual = "manualRunId" in request;
  const automation = await deps.loadAutomation(request.automationId);
  if (!automation || (!manual && !automation.enabled)) return { started: false };
  if (!ScheduledConfigSchema.safeParse(automation.version.config).success) return { started: false };

  const { householdId, id, name, version } = automation;
  // Scheduler leaves out the milliseconds; one spelling keeps the id, and so the run, the same.
  const time = (manual ? deps.now() : new Date(request.scheduledAt)).toISOString();
  const event = createEvent({
    id: manual ? `${id}/manual/${request.manualRunId}` : `${id}/${time}`,
    source: `/households/${householdId}/automations/${id}`,
    type: scheduleFired.type,
    time,
    householdid: householdId,
    data: { scheduledAt: time, manual },
  });
  await deps.startRun(reactorExecutionName(id, event.id), { householdId, definition: { id, name }, version, event });
  return { started: true };
}
