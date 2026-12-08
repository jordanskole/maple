import { z } from "zod";
import type { ActionRegistry } from "./actions.js";
import { EVENT_TYPE_PATTERN, type EventRegistry } from "./events.js";
import { actionRegistry, eventRegistry } from "./registry-entries.js";

/**
 * An automation: one trigger event and the actions that follow it, in `order`.
 * The same schema validates at every boundary: API, database, runtime.
 */
export const AutomationConfigSchema = z.object({
  trigger: z.object({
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

export type Registries = { events: EventRegistry; actions: ActionRegistry };

const shippedRegistries: Registries = { events: eventRegistry, actions: actionRegistry };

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
 * valid params. Reports every problem it can find, not just the first. Never throws.
 */
export function validateAutomationConfig(
  input: unknown,
  registries: Registries = shippedRegistries,
): AutomationValidation {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    return { ok: false, issues: ["An automation config must be an object"] };
  }
  const raw = input as { trigger?: unknown; actions?: unknown };
  const issues: string[] = [];

  const trigger = TriggerSchema.safeParse(raw.trigger);
  if (!trigger.success) {
    issues.push(...formatIssues("trigger", trigger.error));
  } else if (!registries.events.has(trigger.data.eventType)) {
    issues.push(`Unknown trigger event type "${trigger.data.eventType}"`);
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
      const { type: _type, ...params } = action;
      const result = def.params.safeParse(params);
      if (!result.success) {
        for (const issue of result.error.issues) {
          issues.push(`Action at order ${order} (${action.type}): ${issue.path.join(".") || "params"}: ${issue.message}`);
        }
      }
    });
    if (new Set(orders).size !== orders.length) issues.push("actions: Each action needs a unique order");
  }

  if (issues.length > 0) return { ok: false, issues };

  const parsed = AutomationConfigSchema.safeParse(input);
  if (!parsed.success) return { ok: false, issues: formatIssues("", parsed.error) };
  return { ok: true, config: parsed.data };
}
