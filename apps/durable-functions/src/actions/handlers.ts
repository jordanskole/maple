import type { StoredEvent } from "@maple/schema";

export type ActionHandler = (params: Record<string, unknown>, ctx: { event: StoredEvent }) => Promise<unknown>;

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
