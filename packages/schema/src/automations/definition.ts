import { z } from "zod";
import { actionRegistry, type ActionRegistry } from "./actions.js";
import { EVENT_TYPE_PATTERN, eventRegistry, type EventRegistry } from "./events.js";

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

/** Check the shape, then that the trigger and every action are registered with valid params. Never throws. */
export function validateAutomationConfig(
  input: unknown,
  registries: Registries = shippedRegistries,
): AutomationValidation {
  const parsed = AutomationConfigSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      issues: parsed.error.issues.map((issue) =>
        issue.path.length > 0 ? `${issue.path.join(".")}: ${issue.message}` : issue.message,
      ),
    };
  }

  const config = parsed.data;
  const issues: string[] = [];

  if (!registries.events.has(config.trigger.eventType)) {
    issues.push(`Unknown trigger event type "${config.trigger.eventType}"`);
  }

  for (const { order, action } of config.actions) {
    const def = registries.actions.get(action.type);
    if (!def) {
      issues.push(`Unknown action type "${action.type}"`);
      continue;
    }
    const { type: _type, ...params } = action;
    const result = def.params.safeParse(params);
    if (!result.success) {
      for (const issue of result.error.issues) {
        issues.push(`Action at order ${order} (${action.type}): ${issue.path.join(".") || "params"}: ${issue.message}`);
      }
    }
  }

  return issues.length === 0 ? { ok: true, config } : { ok: false, issues };
}
