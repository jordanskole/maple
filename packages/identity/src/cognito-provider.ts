import { MemberIdSchema } from "@maple/schema";
import { ErrorResponse, UserManager, WebStorageStateStore } from "oidc-client-ts";
import { z } from "zod";
import { CLAIMS } from "./aws/claims.js";
import { SessionChangedError, type IdentityProvider, type SignedInIdentity, type SignInChoice } from "./provider.js";

export type CognitoConfig = { authority: string; clientId: string; domain: string; redirectUri: string };

type OidcUser = { profile: Record<string, unknown>; id_token?: string; expired?: boolean; expires_in?: number };

/** Refresh a token with less than this left, so it does not expire on its way to the API. */
const REFRESH_MARGIN_SECONDS = 30;

/** The part of oidc-client-ts's UserManager this provider uses. */
export interface OidcClient {
  signinRedirect(): Promise<void>;
  signinCallback(url: string): Promise<unknown>;
  getUser(): Promise<OidcUser | null>;
  signinSilent(): Promise<OidcUser | null>;
  removeUser(): Promise<void>;
}

/** Runs one change to the stored sign-in at a time, across every tab. */
export type SignInLock = <T>(run: () => Promise<T>) => Promise<T>;

const browserLock: SignInLock = async (run) => await navigator.locks.request("maple.sign-in", run);

const ClaimsSchema = z.object({
  [CLAIMS.memberId]: MemberIdSchema,
  [CLAIMS.householdId]: z.uuid(),
  [CLAIMS.displayName]: z.string().min(1),
});

/** The identity in an ID token's maple claims, or null if any is missing or invalid. Other claims are ignored. */
export function identityFromClaims(claims: Record<string, unknown>): SignedInIdentity | null {
  const parsed = ClaimsSchema.safeParse(claims);
  if (!parsed.success) return null;
  const c = parsed.data;
  return { memberId: c[CLAIMS.memberId], householdId: c[CLAIMS.householdId], displayName: c[CLAIMS.displayName] };
}

/**
 * Sign-in through Cognito's hosted page (authorization code + PKCE). The member comes
 * from the ID token's maple claims, put there by the pre token generation trigger.
 */
export class CognitoIdentityProvider implements IdentityProvider {
  private readonly config: CognitoConfig;
  private readonly client: OidcClient;
  private readonly location: Pick<Location, "href" | "assign">;
  private readonly history: Pick<History, "replaceState">;
  private readonly lock: SignInLock;
  private redirect: Promise<void> | undefined;
  private refreshing: Promise<OidcUser | null> | undefined;

  constructor(options: {
    config: CognitoConfig;
    client?: OidcClient;
    location?: Pick<Location, "href" | "assign">;
    history?: Pick<History, "replaceState">;
    lock?: SignInLock;
  }) {
    this.config = options.config;
    this.client =
      options.client ??
      new UserManager({
        authority: options.config.authority,
        client_id: options.config.clientId,
        redirect_uri: options.config.redirectUri,
        response_type: "code",
        scope: "openid profile",
        userStore: new WebStorageStateStore({ store: window.localStorage }),
        // Cognito rotates refresh tokens, so only `currentUser` refreshes, one at a time.
        automaticSilentRenew: false,
      });
    this.location = options.location ?? window.location;
    this.history = options.history ?? window.history;
    this.lock = options.lock ?? browserLock;
  }

  /** Read from storage every time: another tab may have changed it. */
  async getIdentity(): Promise<SignedInIdentity | null> {
    await (this.redirect ??= this.finishRedirect());
    let user: OidcUser | null;
    try {
      user = await this.currentUser();
    } catch {
      // Offline or a timeout: keep the stored sign-in for the next request to retry.
      user = await this.client.getUser();
    }
    return user ? identityFromClaims(user.profile) : null;
  }

  /** Redirects to the hosted sign-in page; a member id is ignored (the dev stand-in's choice only). */
  async signIn(_options?: { memberId?: string }): Promise<SignedInIdentity> {
    await this.client.signinRedirect();
    // The page navigates away; this never settles in a browser.
    return new Promise<SignedInIdentity>(() => {});
  }

  async signOut(options?: { memberId?: string }): Promise<void> {
    // Under the lock, so a refresh under way in any tab can't store its new tokens after they are removed here.
    const removed = await this.lock(async () => {
      if (options?.memberId && !belongsTo(await this.client.getUser(), options.memberId)) return false;
      await this.client.removeUser();
      return true;
    });
    if (!removed) return;
    const { domain, clientId, redirectUri } = this.config;
    this.location.assign(`${domain}/logout?client_id=${encodeURIComponent(clientId)}&logout_uri=${encodeURIComponent(redirectUri)}`);
  }

  async listSignInChoices(): Promise<SignInChoice[]> {
    const identity = await this.getIdentity();
    return identity ? [{ memberId: identity.memberId, displayName: identity.displayName }] : [];
  }

  /**
   * The member's ID token as a bearer token, refreshed first if it has expired. The member check and the token come
   * from the same stored user. Throws `SessionChangedError` if that isn't the member, or the refresh's own error if
   * it failed for a network reason.
   */
  async authHeaders(memberId: string): Promise<Record<string, string>> {
    const user = await this.currentUser();
    if (!belongsTo(user, memberId)) throw new SessionChangedError();
    return user?.id_token ? { authorization: `Bearer ${user.id_token}` } : {};
  }

  /** If this page load is the return from the sign-in page, store who signed in and clean the URL. */
  private async finishRedirect(): Promise<void> {
    const url = new URL(this.location.href);
    const params = url.searchParams;
    if (!((params.has("code") || params.has("error")) && params.has("state"))) return;
    try {
      await this.lock(() => this.client.signinCallback(url.toString()));
    } catch {
      // A refused sign-in (for example, an account not linked to a member) is just signed out.
    }
    url.search = "";
    this.history.replaceState(null, "", url.toString());
  }

  /** The stored user, refreshed first if the token has expired. Calls made together share one refresh. */
  private async currentUser(): Promise<OidcUser | null> {
    if (this.refreshing) return this.refreshing;
    const user = await this.client.getUser();
    if (!user || !needsRefresh(user)) return user;
    this.refreshing ??= this.lock(() => this.refresh()).finally(() => {
      this.refreshing = undefined;
    });
    return this.refreshing;
  }

  /** Runs under the lock. Another tab may have refreshed, switched or signed out while this one waited for it. */
  private async refresh(): Promise<OidcUser | null> {
    const before = await this.client.getUser();
    if (!before || !needsRefresh(before)) return before;
    try {
      return await this.client.signinSilent();
    } catch (error) {
      // Cognito refused the refresh token (revoked, expired, rotated away). Anything else is for the caller.
      if (!(error instanceof ErrorResponse)) throw error;
      const now = await this.client.getUser();
      // A newer sign-in has been stored since, so the refused token was simply out of date.
      if (now?.id_token !== before.id_token) return now;
      await this.client.removeUser();
      return null;
    }
  }
}

function belongsTo(user: OidcUser | null, memberId: string): boolean {
  return user !== null && identityFromClaims(user.profile)?.memberId === memberId;
}

function needsRefresh(user: OidcUser): boolean {
  return user.expired === true || (user.expires_in !== undefined && user.expires_in < REFRESH_MARGIN_SECONDS);
}

/** The provider configured from Vite env vars. Throws naming the first one missing. */
export function createCognitoProviderFromEnv(env: Record<string, string | undefined>): CognitoIdentityProvider {
  const read = (name: string) => {
    const value = env[name];
    if (!value) throw new Error(`${name} is not set`);
    return value;
  };
  return new CognitoIdentityProvider({
    config: {
      authority: read("VITE_COGNITO_AUTHORITY"),
      clientId: read("VITE_COGNITO_CLIENT_ID"),
      domain: read("VITE_COGNITO_DOMAIN").replace(/\/$/, ""),
      redirectUri: `${window.location.origin}/`,
    },
  });
}

export type ProviderKind = "dev" | "cognito";

/**
 * Which provider VITE_IDENTITY_PROVIDER names. Unset means the dev picker in development, but a
 * production build must name one: it never falls back to a picker that signs anyone in as anyone.
 */
export function resolveProviderKind(kind: string | undefined, production: boolean): ProviderKind {
  if (kind === "dev" || kind === "cognito") return kind;
  if (kind) throw new Error(`VITE_IDENTITY_PROVIDER must be dev or cognito, not ${kind}`);
  if (production) throw new Error("VITE_IDENTITY_PROVIDER is not set: a production build must name its identity provider");
  return "dev";
}
