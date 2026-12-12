import { z } from "zod";
import { EVENT_TYPE_PATTERN } from "./events.js";
import type { Registries } from "./library.js";

/**
 * An automation: one trigger event and the actions that follow it, in `order`.
 * The same schema validates at every boundary: API, database, runtime. A
 * trigger's settings sit beside `eventType`, as an action's params sit beside `type`.
 */
export const AutomationConfigSchema = z.object({
  trigger: z.looseObject({
    eventType: z.string().regex(EVENT_TYPE_PATTERN, "Trigger event type must be Product.Subject.Verb"),
  }),
  actions: z
    .array(
      z.object({
        order: z.number().int().min(0),
        action: z.looseObject({ type: z.string().min(1) }),
      }),
    )
    .min(1, "An automation needs at least one action")
    .refine(
      (actions) => new Set(actions.map((entry) => entry.order)).size === actions.length,
      "Each action needs a unique order",
    ),
});

export type AutomationConfig = z.infer<typeof AutomationConfigSchema>;
export type AutomationAction = AutomationConfig["actions"][number]["action"];

export type AutomationValidation =
  | { ok: true; config: AutomationConfig }
  | { ok: false; issues: string[] };

const TriggerSchema = AutomationConfigSchema.shape.trigger;
const ActionEntrySchema = z.object({
  order: z.number().int().min(0),
  action: z.looseObject({ type: z.string().min(1) }),
});

function formatIssues(prefix: string, error: z.ZodError): string[] {
  return error.issues.map((issue) => {
    const path = [prefix, ...issue.path.map(String)].filter(Boolean).join(".");
    return path ? `${path}: ${issue.message}` : issue.message;
  });
}

/**
 * Check the shape, then that the trigger and every action are registered with
 * valid settings. Reports every problem it can find, not just the first. Never throws.
 * The config returned has every default filled in, and nothing a schema does not know.
 */
export function validateAutomationConfig(input: unknown, registries: Registries): AutomationValidation {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    return { ok: false, issues: ["An automation config must be an object"] };
  }
  const raw = input as { trigger?: unknown; actions?: unknown };
  const issues: string[] = [];
  let parsedTrigger: AutomationConfig["trigger"] | undefined;
  const parsedActions: AutomationConfig["actions"] = [];

  const trigger = TriggerSchema.safeParse(raw.trigger);
  if (!trigger.success) {
    issues.push(...formatIssues("trigger", trigger.error));
  } else {
    const { eventType, ...settings } = trigger.data;
    const def = registries.events.get(eventType);
    const result = def?.settings?.safeParse(settings);
    if (!def) issues.push(`Unknown trigger event type "${eventType}"`);
    else if (result && !result.success) issues.push(...formatIssues("trigger", result.error));
    else parsedTrigger = { eventType, ...(result?.data as Record<string, unknown> | undefined) };
  }

  if (!Array.isArray(raw.actions)) {
    issues.push("actions: An automation needs a list of actions");
  } else {
    if (raw.actions.length === 0) issues.push("actions: An automation needs at least one action");

    const orders: number[] = [];
    raw.actions.forEach((candidate, index) => {
      const entry = ActionEntrySchema.safeParse(candidate);
      if (!entry.success) {
        issues.push(...formatIssues(`actions.${index}`, entry.error));
        return;
      }
      const { order, action } = entry.data;
      orders.push(order);
      const def = registries.actions.get(action.type);
      if (!def) {
        issues.push(`Unknown action type "${action.type}"`);
        return;
      }
      const { type, ...params } = action;
      const result = def.params.safeParse(params);
      if (!result.success) {
        for (const issue of result.error.issues) {
          issues.push(`Action at order ${order} (${type}): ${issue.path.join(".") || "params"}: ${issue.message}`);
        }
      } else {
        parsedActions.push({ order, action: { type, ...(result.data as Record<string, unknown>) } });
      }
    });
    if (new Set(orders).size !== orders.length) issues.push("actions: Each action needs a unique order");
  }

  if (issues.length > 0) return { ok: false, issues };

  const parsed = AutomationConfigSchema.safeParse({ trigger: parsedTrigger, actions: parsedActions });
  if (!parsed.success) return { ok: false, issues: formatIssues("", parsed.error) };
  return { ok: true, config: parsed.data };
}
