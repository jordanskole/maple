import {
  actionRegistry,
  createActionRegistry,
  createEventRegistry,
  defineAction,
  defineEvent,
  eventRegistry,
  type Registries,
} from "@maple/schema";
import { z } from "zod";

/** Starts test runs of the automation runner. */
export const mapleTestTriggered = defineEvent({
  type: "Maple.Test.Triggered",
  description: "Test only: starts a test run of the automation runner.",
  payload: z.object({ note: z.string().optional() }),
});

/** A stub that logs its text. */
export const logNoteAction = defineAction({
  type: "logNote",
  description: "Test only: write a note to the run's log.",
  params: z.object({ text: z.string().min(1) }),
  permission: "create:automation@household",
});

/** A stub that always fails, for the failure scenario. */
export const failAlwaysAction = defineAction({
  type: "failAlways",
  description: "Test only: always fail with the given message.",
  params: z.object({ message: z.string().min(1) }),
  permission: "create:automation@household",
});

/**
 * The registries the reactor validates against: the shipped ones, plus the test
 * event and stub actions when `testEntries` is on (the runner's tests, and a stack
 * deployed with `-c testEntries=on`). They never reach the builder.
 */
export function runnerRegistries(opts: { testEntries: boolean }): Registries {
  if (!opts.testEntries) return { events: eventRegistry, actions: actionRegistry };
  return {
    events: createEventRegistry([...eventRegistry.values(), mapleTestTriggered]),
    actions: createActionRegistry([...actionRegistry.values(), logNoteAction, failAlwaysAction]),
  };
}

/** For the runner's own tests and scenarios. */
export const TEST_REGISTRIES = runnerRegistries({ testEntries: true });
