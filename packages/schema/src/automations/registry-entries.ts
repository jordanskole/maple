import { z } from "zod";
import { createActionRegistry, defineAction, type ActionRegistry } from "./actions.js";
import { createEventRegistry, type EventRegistry } from "./events.js";

/** Prior Art's wait: pause the run for a fixed time. */
export const waitAction = defineAction({
  type: "wait",
  description: "Pause the automation for a fixed time before the next action.",
  params: z.object({ durationMs: z.number().int().positive() }),
  permission: "create:automation@household",
});

/** Every event any box may publish. Empty until the first box registers its events. */
export const eventRegistry: EventRegistry = createEventRegistry([]);

/**
 * Every action an automation may use. These drive the builder's pickers and its
 * Save check, so test-only entries never go here: the runner adds its own for tests.
 */
export const actionRegistry: ActionRegistry = createActionRegistry([waitAction]);
