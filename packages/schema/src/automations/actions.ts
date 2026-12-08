import type { z } from "zod";
import type { Permission } from "../identity/permissions.js";

/** Action types are lowerCamelCase: `sendEmail`. */
export const ACTION_TYPE_PATTERN = /^[a-z][A-Za-z0-9]*$/;

export type ActionDef<P extends z.ZodType = z.ZodType> = {
  type: string;
  description: string;
  params: P;
  /** The catalog permission the automation's author needs to use this action. */
  permission: Permission;
};

export type ActionRegistry = ReadonlyMap<string, ActionDef>;

/** Identity function for inference. */
export function defineAction<P extends z.ZodType>(def: ActionDef<P>): ActionDef<P> {
  return def;
}

export function createActionRegistry(defs: readonly ActionDef[]): ActionRegistry {
  const registry = new Map<string, ActionDef>();
  for (const def of defs) {
    if (!ACTION_TYPE_PATTERN.test(def.type)) {
      throw new Error(`Action type "${def.type}" must be lowerCamelCase`);
    }
    if (registry.has(def.type)) throw new Error(`Duplicate action type "${def.type}"`);
    registry.set(def.type, def);
  }
  return registry;
}

/** Every action an automation may use. Empty until the first box registers its actions. */
export const actionRegistry: ActionRegistry = createActionRegistry([]);
