import type { ActionDef, Registries } from "@maple/schema";
import { TEST_REGISTRIES } from "../src/test-entries.js";

/** The test registries with some actions' `run` replaced. An action not in them is added with `logNote`'s schemas. */
export function registriesWith(runs: Record<string, ActionDef["run"]>): Registries {
  const actions = new Map(TEST_REGISTRIES.actions);
  for (const [type, run] of Object.entries(runs)) {
    actions.set(type, { ...(actions.get(type) ?? TEST_REGISTRIES.actions.get("logNote")!), type, run });
  }
  return { events: TEST_REGISTRIES.events, actions };
}

/** The test registries, counting how often each action runs. */
export function countingActions(): { registries: Registries; calls: Record<string, number> } {
  const calls: Record<string, number> = {};
  const runs: Record<string, ActionDef["run"]> = {};
  for (const { type, run } of TEST_REGISTRIES.actions.values()) {
    if (!run) continue;
    runs[type] = async (params, ctx) => {
      calls[type] = (calls[type] ?? 0) + 1;
      return run(params, ctx);
    };
  }
  return { registries: registriesWith(runs), calls };
}
