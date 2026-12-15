import { createRegistries, defineAction, defineEvent, type Library, type Registries } from "@maple/schema";
import { libraries } from "@maple/library";
import { z } from "zod";

/** Starts test runs of the automation runner. */
export const mapleTestTriggered = defineEvent({
  type: "Maple.Test.Triggered",
  label: "Test run",
  description: "Test only: starts a test run of the automation runner.",
  data: z.object({ note: z.string().optional() }),
});

/** A stub that logs its text. */
export const logNoteAction = defineAction({
  type: "logNote",
  label: "Write a note",
  description: "Test only: write a note to the run's log.",
  params: z.object({ text: z.string().min(1) }),
  permission: "create:automation@household",
  output: z.object({ logged: z.boolean() }),
  async run({ text }) {
    console.log(`[logNote] ${text}`);
    return { logged: true };
  },
});

/** A stub that always fails, for the failure scenario. */
export const failAlwaysAction = defineAction({
  type: "failAlways",
  label: "Always fail",
  description: "Test only: always fail with the given message.",
  params: z.object({ message: z.string().min(1) }),
  permission: "create:automation@household",
  output: z.object({}),
  async run({ message }) {
    throw new Error(message);
  },
});

const testLibrary: Library = { name: "test", events: [mapleTestTriggered], actions: [logNoteAction, failAlwaysAction] };

/**
 * What the reactor validates against and runs: the shipped libraries, plus the
 * test one when `testEntries` is on (the runner's tests, and a stack deployed with
 * `-c testEntries=on`). It never reaches the builder.
 */
export function runnerLibraries(opts: { testEntries: boolean }): Registries {
  return createRegistries(opts.testEntries ? [...libraries, testLibrary] : libraries);
}

/** For the runner's own tests and scenarios. */
export const TEST_REGISTRIES = runnerLibraries({ testEntries: true });
