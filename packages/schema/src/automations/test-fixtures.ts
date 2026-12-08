import { z } from "zod";
import { createActionRegistry, defineAction } from "./actions.js";
import { createEventRegistry, defineEvent } from "./events.js";
import type { Registries } from "./definition.js";

/** Test-only registries. The shipped registries stay empty. */
export const testThingHappened = defineEvent({
  type: "Test.Thing.Happened",
  description: "A thing happened, for tests.",
  payload: z.object({ n: z.number() }),
});

export const noteIt = defineAction({
  type: "noteIt",
  description: "Write a note, for tests.",
  params: z.object({ text: z.string() }),
  permission: "create:automation@household",
});

export const fakeRegistries: Registries = {
  events: createEventRegistry([testThingHappened]),
  actions: createActionRegistry([noteIt]),
};
