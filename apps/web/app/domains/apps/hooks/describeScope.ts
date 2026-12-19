import { PERMISSION_DESCRIPTIONS } from "@maple/schema";

/** The catalog's words, or the scope itself: what an app may do is never hidden. */
export const describeScope = (scope: string) =>
  Object.entries(PERMISSION_DESCRIPTIONS).find(([permission]) => permission === scope)?.[1] ?? scope;
