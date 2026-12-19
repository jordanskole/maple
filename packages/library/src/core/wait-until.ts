import { defineAction } from "@maple/schema";
import { ScheduleSettingsSchema } from "./schedule.js";
import { wait } from "./wait.js";

/** Pause the run until `nextOccurrence`. The reactor suspends the run itself. */
export const waitUntil = defineAction({
  type: "waitUntil",
  label: "Wait until",
  description:
    "Pause the automation until the next time that matches, up to a week away. Each run waits by itself, so one that starts every day can have several waiting for the same time.",
  params: ScheduleSettingsSchema,
  permission: wait.permission,
  handledByRunner: true,
});
