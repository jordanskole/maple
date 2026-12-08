import type { Role, Session } from "@maple/schema";

export interface SignInChoice {
  memberId: string;
  displayName: string;
  role: Role;
}

/**
 * The seam between the app and whoever proves who someone is.
 *
 * A real provider (undecided; Cognito was proposed) implements this and maps
 * its own user id to a member id through the IdentityLink table. Nothing
 * outside the provider ever sees the provider's user id.
 */
export interface IdentityProvider {
  getSession(): Promise<Session | null>;
  signIn(options?: { memberId?: string }): Promise<Session>;
  signOut(): Promise<void>;
  /** Who can be signed in as. Only the dev stand-in returns anyone. */
  listSignInChoices(): Promise<SignInChoice[]>;
}

export type KeyValueStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;
