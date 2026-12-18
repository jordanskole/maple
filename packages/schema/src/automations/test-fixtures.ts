import { z } from "zod";
import { defineAction } from "./actions.js";
import { defineEvent } from "./events.js";
import { createRegistries } from "./library.js";

/** A result with a string, a number and a list of objects, for tests of step results. */
export const fixtureOutput = z.object({
  summary: z.string().meta({ title: "Summary" }),
  high: z.number(),
  items: z.array(z.object({ title: z.string().meta({ title: "Title" }) })).meta({ title: "Items" }),
});

/** A result with a list inside a list, ending in strings, for tests of nested `#each`. */
export const fixtureNestedOutput = z.object({
  groups: z.array(z.object({ name: z.string(), people: z.array(z.string()) })),
});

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
      defineAction({
        type: "fixtureSource",
        label: "Get the fixture",
        description: "Return a result with a string, a number and a list, for tests.",
        params: z.object({}),
        permission: "create:automation@household",
        output: fixtureOutput,
        run: async () => ({ summary: "", high: 0, items: [] }),
      }),
      defineAction({
        type: "fixtureNested",
        label: "Get the groups",
        description: "Return a list of lists, for tests.",
        params: z.object({}),
        permission: "create:automation@household",
        output: fixtureNestedOutput,
        run: async () => ({ groups: [] }),
      }),
      defineAction({
        type: "fixtureMarkdown",
        label: "Say it",
        description: "Take a Markdown text and a number, for tests.",
        params: z.object({ text: z.string().meta({ format: "markdown" }), count: z.number().default(1) }),
        permission: "create:automation@household",
        output: z.null(),
        run: async () => null,
      }),
    ],
  },
]);
