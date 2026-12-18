import type { PrincipalKind } from "../identity/principal.js";

/** Looks up a principal's kind and owners. Members and automations have no owners. `undefined` means unknown. */
export type OwnerLookup = (
  principalId: string,
) => { kind: PrincipalKind; ownerIds: readonly string[] } | undefined;

export type OwnershipResult =
  | { ok: true }
  | { ok: false; reason: "no-owners" | "unknown-owner" | "cycle" | "no-person" };

/**
 * Check the proposed owners of `agentId` (which may not exist in `ownersOf` yet).
 * Walks upward through every owner's owners. Every chain must end at a
 * member; an automation owns nothing, so one anywhere in a chain is refused.
 */
export function validateOwnership(
  agentId: string,
  ownerIds: readonly string[],
  ownersOf: OwnerLookup,
): OwnershipResult {
  if (ownerIds.length === 0) return { ok: false, reason: "no-owners" };

  const visited = new Set<string>();
  const stack = [...ownerIds];
  while (stack.length > 0) {
    const id = stack.pop() as string;
    if (id === agentId) return { ok: false, reason: "cycle" };
    if (visited.has(id)) continue;
    visited.add(id);

    const principal = ownersOf(id);
    if (principal === undefined) return { ok: false, reason: "unknown-owner" };
    if (principal.kind === "automation") return { ok: false, reason: "no-person" };
    if (principal.kind === "agent") {
      if (principal.ownerIds.length === 0) return { ok: false, reason: "no-person" };
      stack.push(...principal.ownerIds);
    }
  }
  return { ok: true };
}
