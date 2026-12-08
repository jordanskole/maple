import type { StoredEvent } from "@maple/schema";

/**
 * A step can run more than once (a retry, or a re-run when its result was not
 * saved). `idempotencyKey` is the same every time the same action of the same run
 * runs, so a handler with side effects can pass it on to the service it calls.
 */
export type ActionContext = { event: StoredEvent; idempotencyKey: string };

export type ActionHandler = (params: Record<string, unknown>, ctx: ActionContext) => Promise<unknown>;

/** One handler per action type that does work (everything but `wait`, which the reactor handles). */
export type ActionHandlers = Record<string, ActionHandler>;

/** The stub actions. Real actions arrive with the first boxes. */
export const defaultActionHandlers: ActionHandlers = {
  async logNote(params) {
    console.log(`[logNote] ${String(params.text)}`);
    return { logged: true };
  },
  async failAlways(params) {
    throw new Error(String(params.message));
  },
};
