import { findAppByClientId, findGrant } from "@maple/prisma";
import type { Member } from "@maple/schema";
import type { PreTokenGenerationTriggerEvent, PreTokenGenerationV2TriggerEvent } from "aws-lambda";
import { CLAIMS, COGNITO_PROVIDER, memberClaims } from "./claims.js";
import { loadPrisma } from "./database.js";

type LinkedMember = Member & { removedAt: Date | null };

/** Version 1 can add claims only to the ID token. Version 2 can add them to the access token too. */
type TriggerEvent = PreTokenGenerationTriggerEvent | PreTokenGenerationV2TriggerEvent;

export type TriggerDeps = {
  findMemberBySub(sub: string): Promise<LinkedMember | null>;
  /** True for a removed app too. Every other client is taken for the web app. */
  isApp(clientId: string): Promise<boolean>;
  hasGrant(clientId: string, memberId: string): Promise<boolean>;
};

/** Cognito sends this message to the calling app word for word: never put a name, an id or a cause in it. */
class SignInRefused extends Error {
  constructor(reason: string) {
    super(`Sign-in refused: ${reason}`);
  }
}

const isVersion1 = (event: TriggerEvent): event is PreTokenGenerationTriggerEvent => event.version === "1";
const isVersion2 = (event: TriggerEvent): event is PreTokenGenerationV2TriggerEvent => event.version === "2";

async function addClaims(deps: TriggerDeps, event: TriggerEvent): Promise<TriggerEvent> {
  if (!isVersion1(event) && !isVersion2(event)) throw new SignInRefused("unexpected event version");
  const sub = event.request.userAttributes.sub;
  if (!sub) throw new SignInRefused("the user has no sub");
  const member = await deps.findMemberBySub(sub);
  if (!member) throw new SignInRefused("this account is not linked to a member");
  if (member.removedAt) throw new SignInRefused("this person was removed from the household");

  const { clientId } = event.callerContext;
  if (await deps.isApp(clientId)) {
    if (!(await deps.hasGrant(clientId, member.id))) throw new SignInRefused("this person has not allowed this app");
    if (isVersion1(event)) throw new SignInRefused("apps can't connect yet");
    event.response = {
      claimsAndScopeOverrideDetails: { accessTokenGeneration: { claimsToAddOrOverride: { [CLAIMS.memberId]: member.id } } },
    };
    return event;
  }

  const claimsToAddOrOverride = memberClaims(member);
  if (isVersion1(event)) {
    event.response.claimsOverrideDetails = { ...event.response.claimsOverrideDetails, claimsToAddOrOverride };
  } else {
    event.response = { claimsAndScopeOverrideDetails: { idTokenGeneration: { claimsToAddOrOverride } } };
  }
  return event;
}

/**
 * Cognito's pre token generation trigger, run for every sign-in and refresh, whatever the client. Resolves the
 * member through IdentityLink. The web app's ID token gets the member's claims; an app the person has allowed
 * gets the member id in its access token. Anyone else gets no token: it throws.
 */
export function createHandler(deps: TriggerDeps) {
  return async (event: TriggerEvent): Promise<TriggerEvent> => {
    try {
      return await addClaims(deps, event);
    } catch (error) {
      // Which client, never who: no sub, member id, name or user attribute goes in the log.
      const origin = { version: event.version, triggerSource: event.triggerSource, clientId: event.callerContext.clientId };
      if (error instanceof SignInRefused) {
        console.warn(error.message, origin);
        throw error;
      }
      // Not ours, so its message may hold anything: log it, and tell the app nothing.
      console.error("Pre token generation failed:", origin, error);
      // eslint-disable-next-line preserve-caught-error -- a cause would travel with the error that the app is shown
      throw new Error("Sign-in failed: try again later");
    }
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

export async function isApp(clientId: string): Promise<boolean> {
  return (await findAppByClientId(await loadPrisma(), clientId)) !== null;
}

export async function hasGrant(clientId: string, memberId: string): Promise<boolean> {
  return (await findGrant(await loadPrisma(), clientId, memberId)) !== null;
}

export const handler = createHandler({ findMemberBySub, isApp, hasGrant });
