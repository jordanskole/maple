import type { z } from "zod";
import type { CloudEvent } from "../events/cloud-event.js";
import type { Permission } from "../identity/permissions.js";
import type { HouseholdAccess } from "./household.js";

/** Action types are lowerCamelCase: `sendEmail`. */
export const ACTION_TYPE_PATTERN = /^[a-z][A-Za-z0-9]*$/;

/**
 * What an action is given besides its params. An action can run more than once (a
 * retry, or a re-run when its result was not saved). `idempotencyKey` is the same
 * every time the same action of the same run runs, so an action with side effects
 * can pass it on to the service it calls. `household` reaches the household's chat and calendar, and the connected mailboxes of whoever saved the automation.
 */
export type ActionContext = { event: CloudEvent; idempotencyKey: string; household: HouseholdAccess };

export type ActionDef<P extends z.ZodType = z.ZodType, O extends z.ZodType = z.ZodType> = {
  type: string;
  /** What people see: short and in sentence case. An action's starts with a verb ("Get the forecast"). */
  label: string;
  description: string;
  /** What may be saved. What comes out of it is filled and parsed again at each run, so it must accept its own output: no `transform` to another type. */
  params: P;
  /**
   * What the params must be once their placeholders are filled, when that is less strict than `params`: a text that must
   * be written may still fill to nothing. `params` if left out. `params` alone decides what may be saved.
   */
  filledParams?: z.ZodType<z.output<P>>;
  /** The catalog permission the automation's author needs to use this action. */
  permission: Permission;
  /** The shape of what `run` returns; a result that does not match fails the action. Results are stored as JSON, so one that returns nothing returns null: `z.null()`. */
  output?: O;
  run?(params: z.output<P>, ctx: ActionContext): Promise<z.output<O>>;
  /** The reactor does this one itself, so it has no `run` (`wait`). Another needs its own branch in the reactor; a test there says so. */
  handledByRunner?: true;
};

export type ActionRegistry = ReadonlyMap<string, ActionDef>;

/** Identity function for inference. */
export function defineAction<P extends z.ZodType, O extends z.ZodType>(def: ActionDef<P, O>): ActionDef<P, O> {
  return def;
}
