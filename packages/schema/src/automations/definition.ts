import { z } from "zod";
import { EVENT_TYPE_PATTERN } from "./events.js";
import type { Registries } from "./library.js";
import { ResultObjectSchema, type ResultObject, type ResultValue } from "./result-value.js";
import { availableResults, placeholderIssues } from "./results.js";

/** Step names are lowerCamelCase, like action types, so `{{forecast.summary}}` reads as a path. */
export const STEP_NAME_PATTERN = /^[a-z][A-Za-z0-9]*$/;
/** Saved automations hold names, so this can be raised but never lowered. */
export const MAX_STEP_NAME_LENGTH = 40;
const TOO_LONG = `A step name may have at most ${MAX_STEP_NAME_LENGTH} characters`;

/** The name `{{trigger.…}}` uses for the trigger event, so no step may have it. */
export const TRIGGER_NAME = "trigger";

/** The name inside `{{#each}}` for the current item, so no step may have it either. */
export const THIS_NAME = "this";

/**
 * Names placeholders use for something else, then names kept back for what they may offer later. Adding one once
 * automations have step names breaks the steps saved under it.
 */
export const RESERVED_NAMES: readonly string[] = [
  TRIGGER_NAME,
  THIS_NAME,
  ...["automation", "event", "household", "index", "item", "now", "run", "steps"],
];

const StepNameSchema = z
  .string()
  .max(MAX_STEP_NAME_LENGTH, TOO_LONG)
  .regex(STEP_NAME_PATTERN, "Step name must be lowerCamelCase")
  .superRefine((name, ctx) => {
    if (RESERVED_NAMES.includes(name)) ctx.addIssue({ code: "custom", message: `"${name}" is not a step name` });
  });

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
        /** What later steps call this step's result in `{{name.field}}`. Steps saved before names existed have none and cannot be used. */
        name: StepNameSchema.optional(),
        action: z.looseObject({ type: z.string().min(1) }),
      }),
    )
    .min(1, "An automation needs at least one action")
    .refine(
      (actions) => new Set(actions.map((entry) => entry.order)).size === actions.length,
      "Each action needs a unique order",
    )
    .refine((actions) => {
      const names = actions.flatMap((entry) => (entry.name === undefined ? [] : [entry.name]));
      return new Set(names).size === names.length;
    }, "Step names must be unique"),
});

export type AutomationConfig = z.infer<typeof AutomationConfigSchema>;
/** One entry of `actions`: its place, the name later steps use, and the action itself. */
export type AutomationStep = AutomationConfig["actions"][number];

export type AutomationValidation =
  | { ok: true; config: AutomationConfig }
  | { ok: false; issues: string[] };

const TriggerSchema = AutomationConfigSchema.shape.trigger;
// Any text passes as a step name here: the name is checked by hand below, for its own messages.
const ActionEntrySchema = AutomationConfigSchema.shape.actions.element.extend({ name: z.string().optional() });

function formatIssues(prefix: string, error: z.ZodError): string[] {
  return error.issues.map((issue) => {
    const path = [prefix, ...issue.path.map(String)].filter(Boolean).join(".");
    return path ? `${path}: ${issue.message}` : issue.message;
  });
}

/** Every string in a step's params, with where it is: `text`, or `blocks.0.text` inside a card. */
export function stringLeaves(value: ResultValue, path: string[]): [string, string][] {
  if (typeof value === "string") return [[path.join("."), value]];
  if (Array.isArray(value)) return value.flatMap((item, index) => stringLeaves(item, [...path, String(index)]));
  if (typeof value === "object" && value !== null) {
    return Object.entries(value).flatMap(([key, item]) => stringLeaves(item, [...path, key]));
  }
  return [];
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
  let triggerKnown = false;
  const parsedActions: AutomationConfig["actions"] = [];

  const trigger = TriggerSchema.safeParse(raw.trigger);
  if (!trigger.success) {
    issues.push(...formatIssues("trigger", trigger.error));
  } else {
    const { eventType, ...settings } = trigger.data;
    const def = registries.events.get(eventType);
    const result = def?.settings?.pipe(ResultObjectSchema).safeParse(settings);
    triggerKnown = def !== undefined;
    if (!def) issues.push(`Unknown trigger event type "${eventType}"`);
    else if (result && !result.success) issues.push(...formatIssues("trigger", result.error));
    else parsedTrigger = { eventType, ...result?.data };
  }

  if (!Array.isArray(raw.actions)) {
    issues.push("actions: An automation needs a list of actions");
  } else {
    if (raw.actions.length === 0) issues.push("actions: An automation needs at least one action");

    const orders: number[] = [];
    const names: string[] = [];
    // Every step that has a valid shape, even if its params fail, so one bad step does not hide the others' results.
    const steps: AutomationConfig["actions"] = [];
    const toCheck: { order: number; type: string; params: ResultObject }[] = [];
    raw.actions.forEach((candidate, index) => {
      const entry = ActionEntrySchema.safeParse(candidate);
      if (!entry.success) {
        issues.push(...formatIssues(`actions.${index}`, entry.error));
        return;
      }
      const { order, name, action } = entry.data;
      orders.push(order);
      steps.push({ order, ...(name === undefined ? {} : { name }), action });
      if (name !== undefined) {
        names.push(name);
        if (RESERVED_NAMES.includes(name)) issues.push(`"${name}" is not a step name`);
        else if (!STEP_NAME_PATTERN.test(name)) issues.push(`Step name "${name}" must be lowerCamelCase`);
        else if (name.length > MAX_STEP_NAME_LENGTH) issues.push(TOO_LONG);
      }
      const def = registries.actions.get(action.type);
      if (!def) {
        issues.push(`Unknown action type "${action.type}"`);
        return;
      }
      const { type, ...params } = action;
      const result = def.params.pipe(ResultObjectSchema).safeParse(params);
      if (!result.success) {
        for (const issue of result.error.issues) {
          issues.push(`Action at order ${order} (${type}): ${issue.path.join(".") || "params"}: ${issue.message}`);
        }
      } else {
        parsedActions.push({ order, ...(name === undefined ? {} : { name }), action: { type, ...result.data } });
        toCheck.push({ order, type, params: result.data });
      }
    });
    if (new Set(orders).size !== orders.length) issues.push("actions: Each action needs a unique order");
    if (new Set(names).size !== names.length) issues.push("Step names must be unique");

    // Without a known trigger there is nothing to check its placeholders against.
    if (triggerKnown && parsedTrigger) {
      const config = { trigger: { eventType: parsedTrigger.eventType }, actions: steps };
      for (const { order, type, params } of toCheck) {
        const results = availableResults(config, registries, order);
        for (const [param, text] of stringLeaves(params, [])) {
          for (const message of placeholderIssues(text, results)) {
            issues.push(`Action at order ${order} (${type}): ${param}: ${message}`);
          }
        }
      }
    }
  }

  if (issues.length > 0) return { ok: false, issues };

  const parsed = AutomationConfigSchema.safeParse({ trigger: parsedTrigger, actions: parsedActions });
  if (!parsed.success) return { ok: false, issues: formatIssues("", parsed.error) };
  return { ok: true, config: parsed.data };
}
