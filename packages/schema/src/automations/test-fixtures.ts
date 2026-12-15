import { z } from "zod";
import { defineAction } from "./actions.js";
import { defineEvent } from "./events.js";
import { createRegistries } from "./library.js";

/** Test-only registries. The real libraries are in `@maple/library`. */
export const fakeRegistries = createRegistries([
  {
    name: "test",
    events: [
      defineEvent({ type: "Test.Thing.Happened", label: "Thing happened", description: "A thing happened, for tests.", data: z.object({ n: z.number() }) }),
      defineEvent({
        type: "Test.Clock.Ticked",
        label: "Clock ticked",
        description: "A trigger with settings, for tests.",
        data: z.object({}),
        settings: z.object({ at: z.string(), n: z.number().default(3) }),
      }),
    ],
    actions: [
      defineAction({
        type: "noteIt",
        label: "Note it",
        description: "Write a note, for tests.",
        params: z.object({ text: z.string(), loud: z.boolean().default(false) }),
        permission: "create:automation@household",
        output: z.object({}),
        run: async () => ({}),
      }),
    ],
  },
]);
