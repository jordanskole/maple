import { createHash } from "node:crypto";

/** Lambda durable execution names: 1–64 characters of [A-Za-z0-9_-]. */
const MAX_NAME_LENGTH = 64;
const REACTOR_PREFIX = "reactor-";

/**
 * One reactor run per automation and triggering event, whatever its version, so
 * editing an automation never runs an event again. Two UUIDs do not fit in 64
 * characters, so the name carries a hash of them; the readable ids are on the
 * AutomationInstance row.
 */
export function reactorExecutionName(definitionId: string, eventId: string): string {
  const hash = createHash("sha256").update(`${definitionId}:${eventId}`).digest("hex");
  return `${REACTOR_PREFIX}${hash.slice(0, MAX_NAME_LENGTH - REACTOR_PREFIX.length)}`;
}

/** One dispatcher run per household and timer tick. */
export function dispatcherExecutionName(householdId: string, scheduledAt: Date): string {
  return `dispatch-${householdId}-${Math.floor(scheduledAt.getTime() / 1000)}`;
}
