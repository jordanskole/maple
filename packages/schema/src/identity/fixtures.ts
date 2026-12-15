import type { Household, Member } from "./member.js";
import type { StarterRoleName } from "./roles.js";

/**
 * A placeholder household for local development: the dev sign-in and the
 * database seed both use it, so their ids agree. Placeholder names only.
 */
export const PLACEHOLDER_HOUSEHOLD: Household = {
  id: "01a252f3-3400-7fb3-b858-0450ca74b43e",
  name: "Placeholder Household",
  timeZone: "America/Detroit",
};

const householdId = PLACEHOLDER_HOUSEHOLD.id;

/** `starterRole` names the role the seed gives each member. Nothing reads it once they have one. */
export const PLACEHOLDER_MEMBERS: readonly (Member & { starterRole: StarterRoleName })[] = [
  { id: "01a252f3-3401-7a88-be25-3af006cb5f4e", householdId, displayName: "Parent A", starterRole: "parent" },
  { id: "01a252f3-3402-7ddd-b468-5ad054571e05", householdId, displayName: "Parent B", starterRole: "parent" },
  { id: "01a252f3-3403-7e3a-a3cf-48e4ac432532", householdId, displayName: "Kid 1", starterRole: "kid" },
  { id: "01a252f3-3404-7474-ab99-5c578cb07bce", householdId, displayName: "Kid 2", starterRole: "kid" },
  { id: "01a252f3-3405-7688-b02f-c952102b4d2b", householdId, displayName: "Kid 3", starterRole: "kid" },
];
