import { z } from "zod";
import { createActionRegistry, defineAction, type ActionRegistry } from "./actions.js";
import { createEventRegistry, defineEvent, type EventRegistry } from "./events.js";

/** Starts test runs of the automation runner. Removed when real boxes publish events. */
export const mapleTestTriggered = defineEvent({
  type: "Maple.Test.Triggered",
  description: "Test only: starts a test run of the automation runner.",
  payload: z.object({ note: z.string().optional() }),
});

/** Prior Art's wait: pause the run for a fixed time. */
export const waitAction = defineAction({
  type: "wait",
  description: "Pause the automation for a fixed time before the next action.",
  params: z.object({ durationMs: z.number().int().positive() }),
  permission: "create:automation@household",
});

/** A stub that logs its text. Removed when real boxes register actions. */
export const logNoteAction = defineAction({
  type: "logNote",
  description: "Test only: write a note to the run's log.",
  params: z.object({ text: z.string().min(1) }),
  permission: "create:automation@household",
});

/** A stub that always fails, for the failure scenario. Removed when real boxes register actions. */
export const failAlwaysAction = defineAction({
  type: "failAlways",
  description: "Test only: always fail with the given message.",
  params: z.object({ message: z.string().min(1) }),
  permission: "create:automation@household",
});

/** Every event any box may publish. */
export const eventRegistry: EventRegistry = createEventRegistry([mapleTestTriggered]);

/** Every action an automation may use. */
export const actionRegistry: ActionRegistry = createActionRegistry([waitAction, logNoteAction, failAlwaysAction]);
