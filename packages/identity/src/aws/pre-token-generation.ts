import type { Member } from "@maple/schema";
import type { PreTokenGenerationTriggerEvent } from "aws-lambda";
import { COGNITO_PROVIDER, memberClaims } from "./claims.js";
import { loadPrisma } from "./database.js";

type LinkedMember = Member & { removedAt: Date | null };

export type TriggerDeps = { findMemberBySub(sub: string): Promise<LinkedMember | null> };

/**
 * Cognito's pre token generation trigger (V1, ID token). Resolves the member through
 * IdentityLink and adds it to the ID token. An unlinked user or a removed member gets no token: it throws.
 */
export function createHandler(deps: TriggerDeps) {
  return async (event: PreTokenGenerationTriggerEvent): Promise<PreTokenGenerationTriggerEvent> => {
    const sub = event.request.userAttributes.sub;
    if (!sub) throw new Error("Sign-in refused: the user has no sub");
    const member = await deps.findMemberBySub(sub);
    if (!member) throw new Error("Sign-in refused: this account is not linked to a member");
    if (member.removedAt) throw new Error("Sign-in refused: this person was removed from the household");
    event.response.claimsOverrideDetails = {
      ...event.response.claimsOverrideDetails,
      claimsToAddOrOverride: memberClaims(member),
    };
    return event;
  };
}

export async function findMemberBySub(sub: string): Promise<LinkedMember | null> {
  const prisma = await loadPrisma();
  const link = await prisma.identityLink.findUnique({
    where: { provider_providerUserId: { provider: COGNITO_PROVIDER, providerUserId: sub } },
    select: { member: { select: { id: true, householdId: true, displayName: true, removedAt: true } } },
  });
  return link?.member ?? null;
}

export const handler = createHandler({ findMemberBySub });
