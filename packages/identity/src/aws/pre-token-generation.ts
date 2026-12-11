import { GetParameterCommand, SSMClient } from "@aws-sdk/client-ssm";
import { createPrismaClient, type PrismaClient } from "@maple/prisma";
import { RoleSchema, type Member } from "@maple/schema";
import type { PreTokenGenerationTriggerEvent } from "aws-lambda";
import { COGNITO_PROVIDER, memberClaims } from "./claims.js";

export type TriggerDeps = { findMemberBySub(sub: string): Promise<Member | null> };

/**
 * Cognito's pre token generation trigger (V1, ID token). Resolves the member through
 * IdentityLink and adds it to the ID token. An unlinked user gets no token: it throws.
 */
export function createHandler(deps: TriggerDeps) {
  return async (event: PreTokenGenerationTriggerEvent): Promise<PreTokenGenerationTriggerEvent> => {
    const sub = event.request.userAttributes.sub;
    if (!sub) throw new Error("Sign-in refused: the user has no sub");
    const member = await deps.findMemberBySub(sub);
    if (!member) throw new Error("Sign-in refused: this account is not linked to a member");
    event.response.claimsOverrideDetails = {
      ...event.response.claimsOverrideDetails,
      claimsToAddOrOverride: memberClaims(member),
    };
    return event;
  };
}

/** Load once per container; forget a failure so the next invocation tries again. */
function cacheUntilRejected<T>(load: () => Promise<T>): () => Promise<T> {
  let cached: Promise<T> | undefined;
  return () => {
    cached ??= load().catch((error: unknown) => {
      cached = undefined;
      throw error;
    });
    return cached;
  };
}

const loadPrisma = cacheUntilRejected(async (): Promise<PrismaClient> => {
  const direct = process.env.DATABASE_URL;
  if (direct) return createPrismaClient(direct);
  const name = process.env.DATABASE_URL_PARAMETER;
  if (!name) throw new Error("DATABASE_URL_PARAMETER is not set");
  const result = await new SSMClient({}).send(new GetParameterCommand({ Name: name, WithDecryption: true }));
  const value = result.Parameter?.Value;
  if (!value) throw new Error(`Parameter ${name} has no value`);
  return createPrismaClient(value);
});

export async function findMemberBySub(sub: string): Promise<Member | null> {
  const prisma = await loadPrisma();
  const link = await prisma.identityLink.findUnique({
    where: { provider_providerUserId: { provider: COGNITO_PROVIDER, providerUserId: sub } },
    include: { member: true },
  });
  if (!link) return null;
  const { id, householdId, displayName, role } = link.member;
  // Bridge until members' roles come from MemberRole (Task 6, same PR): only members that predate it have the legacy
  // column, so members created by the new code cannot sign in until then.
  return { id, householdId, displayName, role: RoleSchema.parse(role) };
}

export const handler = createHandler({ findMemberBySub });
