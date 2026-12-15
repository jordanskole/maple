import { ACTION_TYPE_PATTERN, type ActionDef, type ActionRegistry } from "./actions.js";
import type { EventDef, EventRegistry } from "./events.js";

/**
 * A set of triggers and actions that belong together: data plus functions, and
 * nothing else. The ones Maple ships are in `@maple/library`.
 */
export type Library = { name: string; events: readonly EventDef[]; actions: readonly ActionDef[] };

/** The triggers and actions an automation may use, by type. */
export type Registries = { events: EventRegistry; actions: ActionRegistry };

/** Collect libraries into registries. Throws on a duplicate type, a blank label, or an action that could not run. */
export function createRegistries(libraries: readonly Library[]): Registries {
  const events = new Map<string, EventDef>();
  const actions = new Map<string, ActionDef>();
  for (const library of libraries) {
    for (const def of library.events) {
      if (!def.label.trim()) throw new Error(`Event "${def.type}" needs a label`);
      if (events.has(def.type)) throw new Error(`Duplicate event type "${def.type}" (library "${library.name}")`);
      events.set(def.type, def);
    }
    for (const def of library.actions) {
      if (!ACTION_TYPE_PATTERN.test(def.type)) throw new Error(`Action type "${def.type}" must be lowerCamelCase`);
      if (!def.label.trim()) throw new Error(`Action "${def.type}" needs a label`);
      if (actions.has(def.type)) throw new Error(`Duplicate action type "${def.type}" (library "${library.name}")`);
      if (!def.handledByRunner && !def.run) throw new Error(`Action "${def.type}" needs a run function`);
      if (def.run && !def.output) throw new Error(`Action "${def.type}" needs an output schema`);
      actions.set(def.type, def);
    }
  }
  return { events, actions };
}
