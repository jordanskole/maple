import { z } from "zod";
import { AutomationConfigSchema } from "../automations/definition.js";
import { AutomationInstanceStatusSchema } from "../automations/instance-status.js";

/** `config` is checked against the libraries by the API, which names every problem it finds. */
export const SaveAutomationRequestSchema = z.object({
  name: z.string().trim().min(1, "Enter a name").max(100, "Use 100 characters or fewer"),
  config: z.unknown(),
});
export type SaveAutomationRequest = z.infer<typeof SaveAutomationRequestSchema>;

export const SetAutomationEnabledRequestSchema = z.object({ enabled: z.boolean() });
export type SetAutomationEnabledRequest = z.infer<typeof SetAutomationEnabledRequestSchema>;

export const AutomationSummarySchema = z.object({
  id: z.uuid(),
  name: z.string(),
  enabled: z.boolean(),
  lastRun: z.object({ status: AutomationInstanceStatusSchema, startedAt: z.iso.datetime() }).nullable(),
});
export type AutomationSummary = z.infer<typeof AutomationSummarySchema>;

export const AutomationDetailSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  enabled: z.boolean(),
  version: z.number().int(),
  config: AutomationConfigSchema,
});
export type AutomationDetail = z.infer<typeof AutomationDetailSchema>;

/** `switchOnError` says why a saved automation is off; null when it is on. */
export const SaveAutomationResponseSchema = z.object({
  automation: AutomationDetailSchema,
  switchOnError: z.string().nullable(),
});
export type SaveAutomationResponse = z.infer<typeof SaveAutomationResponseSchema>;
