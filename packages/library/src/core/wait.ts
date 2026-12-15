import { defineAction } from "@maple/schema";
import { z } from "zod";

/** Prior Art's wait: pause the run for a fixed time. The reactor suspends the run itself. */
export const wait = defineAction({
  type: "wait",
  label: "Wait",
  description: "Pause the automation for a fixed time before the next action.",
  params: z.object({
    // The builder shows it as a number and a unit (`input: "duration"`).
    durationMs: z.number().int().positive("Enter a time longer than 0").meta({ title: "How long", input: "duration" }),
  }),
  permission: "create:automation@household",
  handledByRunner: true,
});
