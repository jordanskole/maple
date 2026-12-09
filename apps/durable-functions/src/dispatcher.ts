import type { AutomationConfig } from "@maple/schema";
import type { StoredEvent } from "@maple/schema";
import { reactorExecutionName } from "./run/execution-name.js";
import type { AutomationRef, DispatcherInput, ReactorInput, RunContext, RunControl } from "./run/types.js";

/**
 * Each event paired with every automation whose trigger is exactly its type and
 * that was enabled at or before the event happened. Pure.
 */
export function matchEvents(definitions: AutomationRef[], events: StoredEvent[]): ReactorInput[] {
  const matches: ReactorInput[] = [];
  for (const definition of definitions) {
    const eventType = (definition.version.config as Partial<AutomationConfig> | null)?.trigger?.eventType;
    const enabledAt = Date.parse(definition.enabledAt);
    for (const event of events) {
      if (event.type !== eventType) continue;
      if (Date.parse(event.occurredAt) < enabledAt) continue;
      matches.push({
        householdId: event.householdId,
        definition: { id: definition.id, name: definition.name },
        version: definition.version,
        event,
      });
    }
  }
  return matches;
}

/**
 * Prior Art's per-institution dispatcher, per household: start one reactor run
 * per matching automation and event, without waiting for the runs to finish.
 * The execution name makes a repeated start a no-op.
 */
/** `started` and `skipped` are best effort: see RunControl.start. */
export async function runDispatcher(
  ctx: RunContext,
  input: DispatcherInput,
  deps: { control: Pick<RunControl, "start"> },
): Promise<{ started: number; skipped: number }> {
  let started = 0;
  let skipped = 0;
  for (const match of matchEvents(input.definitions, input.events)) {
    const name = reactorExecutionName(match.definition.id, match.event.id);
    const result = await ctx.step(`start-${name}`, () => deps.control.start(name, match));
    if (result.started) started += 1;
    else skipped += 1;
  }
  return { started, skipped };
}
