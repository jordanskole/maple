// The team's logic. It does not import Hono, so the routes stay thin and this can be tested without HTTP.
import type { Accounts } from "@maple/identity/aws";
import { listMembers, listRoles, type PrismaClient } from "@maple/prisma";
import type { HouseholdRole, TeamMember } from "@maple/schema";
import type { Caller } from "../shared/caller.js";

export type TeamDeps = { prisma: PrismaClient; accounts: Accounts };

/**
 * Everyone in the caller's household, removed people included. A member's username comes from their account:
 * IdentityLink finds the account, the user pool holds the username. The provider's own ids stay in here.
 */
export async function listTeam(deps: TeamDeps, caller: Caller): Promise<TeamMember[]> {
  const members = await listMembers(deps.prisma, caller.householdId);
  const links = await deps.accounts.links.linksForMembers(members.map((m) => m.id)); // member id -> sub
  const usernameBySub = new Map((await deps.accounts.store.list()).map((u) => [u.sub, u.preferredUsername]));

  return members.map((member) => {
    const sub = links.get(member.id);
    return {
      id: member.id,
      displayName: member.displayName,
      roles: member.roles,
      // No link: no sign-in. A link whose account is gone: a sign-in with no name to show.
      account: sub === undefined ? null : { username: usernameBySub.get(sub) ?? null },
      removedAt: member.removedAt ? member.removedAt.toISOString() : null,
    };
  });
}

export function listHouseholdRoles(deps: TeamDeps, caller: Caller): Promise<HouseholdRole[]> {
  return listRoles(deps.prisma, caller.householdId);
}
