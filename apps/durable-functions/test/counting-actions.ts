import { defaultActionHandlers, type ActionHandlers } from "../src/actions/handlers.js";

/** The default handlers, counting how often each runs. */
export function countingActions(): { actions: ActionHandlers; calls: Record<string, number> } {
  const calls: Record<string, number> = {};
  const actions: ActionHandlers = {};
  for (const [type, handler] of Object.entries(defaultActionHandlers)) {
    actions[type] = async (params, ctx) => {
      calls[type] = (calls[type] ?? 0) + 1;
      return handler(params, ctx);
    };
  }
  return { actions, calls };
}
