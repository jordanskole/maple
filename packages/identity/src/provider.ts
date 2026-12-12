/** Who an identity provider says is signed in. What they may do comes from the API (`GET /v1/me`), never from here. */
export type SignedInIdentity = { memberId: string; householdId: string; displayName: string };

export interface SignInChoice {
  memberId: string;
  displayName: string;
  /** A short note beside the name in a picker. Display only. */
  detail?: string;
}

/**
 * The seam between the app and whoever proves who someone is: it answers who
 * is signed in, and how to prove that to the API.
 *
 * A provider maps its own user id to a member id through the IdentityLink
 * table. Nothing outside the provider ever sees the provider's user id.
 */
export interface IdentityProvider {
  getIdentity(): Promise<SignedInIdentity | null>;
  signIn(options?: { memberId?: string }): Promise<SignedInIdentity>;
  /** With a member id, only if the stored sign-in is still theirs: every tab shares it, so another may have replaced it. */
  signOut(options?: { memberId?: string }): Promise<void>;
  /** Who can be signed in as. The dev stand-in lists everyone; a real provider lists at most the signed-in member. */
  listSignInChoices(): Promise<SignInChoice[]>;
  /**
   * The headers that prove to the API that this member is calling. Ask for them on every request. Reads the stored
   * sign-in each time, and throws `SessionChangedError` when it is gone or someone else's.
   */
  authHeaders(memberId: string): Promise<Record<string, string>>;
}

/** The stored sign-in is no longer the one this session began with, usually because of another tab. Nothing was sent. */
export class SessionChangedError extends Error {
  constructor() {
    super("The person signed in has changed.");
    this.name = "SessionChangedError";
  }
}

export type KeyValueStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;
