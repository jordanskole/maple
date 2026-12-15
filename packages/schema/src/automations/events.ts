import type { z } from "zod";

/** Event types are `Product.Subject.Verb`, each segment PascalCase: `Mail.Dates.Extracted`. */
export const EVENT_TYPE_PATTERN = /^[A-Z][A-Za-z0-9]*\.[A-Z][A-Za-z0-9]*\.[A-Z][A-Za-z0-9]*$/;

export type EventDef<D extends z.ZodType = z.ZodType, S extends z.ZodType = z.ZodType> = {
  type: string;
  /** What people see: short and in sentence case. An action's starts with a verb ("Get the forecast"). */
  label: string;
  description: string;
  /** The shape of the event's `data`. */
  data: D;
  /** What an automation sets when it uses this event as its trigger, such as a time. An object schema. */
  settings?: S;
};

export type EventRegistry = ReadonlyMap<string, EventDef>;

/** Identity function for inference; throws if the type does not follow `Product.Subject.Verb`. */
export function defineEvent<D extends z.ZodType, S extends z.ZodType>(def: EventDef<D, S>): EventDef<D, S> {
  if (!EVENT_TYPE_PATTERN.test(def.type)) {
    throw new Error(`Event type "${def.type}" must be Product.Subject.Verb in PascalCase`);
  }
  return def;
}
