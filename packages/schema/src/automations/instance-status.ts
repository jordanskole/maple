import { z } from "zod";

/** Where one automation run stands. */
export const AutomationInstanceStatusSchema = z.enum(["running", "done", "failed"]);

export type AutomationInstanceStatus = z.infer<typeof AutomationInstanceStatusSchema>;
