import type { z } from "zod";

/** Event types are `Product.Subject.Verb`, each segment PascalCase: `Mail.Dates.Extracted`. */
export const EVENT_TYPE_PATTERN = /^[A-Z][A-Za-z0-9]*\.[A-Z][A-Za-z0-9]*\.[A-Z][A-Za-z0-9]*$/;

export type EventDef<P extends z.ZodType = z.ZodType> = {
  type: string;
  description: string;
  payload: P;
};

export type EventRegistry = ReadonlyMap<string, EventDef>;

/** Identity function for inference; throws if the type does not follow `Product.Subject.Verb`. */
export function defineEvent<P extends z.ZodType>(def: EventDef<P>): EventDef<P> {
  if (!EVENT_TYPE_PATTERN.test(def.type)) {
    throw new Error(`Event type "${def.type}" must be Product.Subject.Verb in PascalCase`);
  }
  return def;
}

export function createEventRegistry(defs: readonly EventDef[]): EventRegistry {
  const registry = new Map<string, EventDef>();
  for (const def of defs) {
    if (registry.has(def.type)) throw new Error(`Duplicate event type "${def.type}"`);
    registry.set(def.type, def);
  }
  return registry;
}

/** Every event any box may publish. Empty until the first box registers its events. */
export const eventRegistry: EventRegistry = createEventRegistry([]);
