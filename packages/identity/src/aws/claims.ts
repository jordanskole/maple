import { MemberSchema, type Member } from "@maple/schema";

/** The `IdentityLink.provider` value for Cognito users. */
export const COGNITO_PROVIDER = "cognito";

/**
 * The ID-token claims the pre token generation trigger adds and the browser reads.
 * Browser-safe: this file must import nothing from Prisma or Node.
 */
export const CLAIMS = {
  memberId: "maple:memberId",
  householdId: "maple:householdId",
  displayName: "maple:displayName",
} as const;

/** The claims for a member. Throws if the member does not validate. */
export function memberClaims(member: Member): Record<string, string> {
  const valid = MemberSchema.parse(member);
  return {
    [CLAIMS.memberId]: valid.id,
    [CLAIMS.householdId]: valid.householdId,
    [CLAIMS.displayName]: valid.displayName,
  };
}
