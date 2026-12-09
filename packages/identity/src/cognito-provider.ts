import { MemberIdSchema, RoleSchema, permissionsForRole, type Session } from "@maple/schema";
import { ErrorResponse, UserManager, WebStorageStateStore } from "oidc-client-ts";
import { z } from "zod";
import { CLAIMS } from "./aws/claims.js";
import type { IdentityProvider, SignInChoice } from "./provider.js";

export type CognitoConfig = { authority: string; clientId: string; domain: string; redirectUri: string };

type OidcUser = { profile: Record<string, unknown>; expired?: boolean };

/** The part of oidc-client-ts's UserManager this provider uses. */
export interface OidcClient {
  signinRedirect(): Promise<void>;
  signinCallback(url: string): Promise<unknown>;
  getUser(): Promise<OidcUser | null>;
  signinSilent(): Promise<OidcUser | null>;
  removeUser(): Promise<void>;
}

const ClaimsSchema = z.object({
  [CLAIMS.memberId]: MemberIdSchema,
  [CLAIMS.householdId]: z.uuid(),
  [CLAIMS.role]: RoleSchema,
  [CLAIMS.displayName]: z.string().min(1),
});

/** The session and sign-in choice in an ID token's maple claims, or null if any is missing or invalid. */
export function sessionFromClaims(claims: Record<string, unknown>): { session: Session; choice: SignInChoice } | null {
  const parsed = ClaimsSchema.safeParse(claims);
  if (!parsed.success) return null;
  const c = parsed.data;
  const role = c[CLAIMS.role];
  return {
    session: { memberId: c[CLAIMS.memberId], householdId: c[CLAIMS.householdId], role, permissions: permissionsForRole(role) },
    choice: { memberId: c[CLAIMS.memberId], displayName: c[CLAIMS.displayName], role },
  };
}

type Signed = { session: Session; choice: SignInChoice } | null;

/**
 * Sign-in through Cognito's hosted page (authorization code + PKCE). The member comes
 * from the ID token's maple claims, put there by the pre token generation trigger.
 */
export class CognitoIdentityProvider implements IdentityProvider {
  private readonly config: CognitoConfig;
  private readonly client: OidcClient;
  private readonly location: Pick<Location, "href" | "assign">;
  private readonly history: Pick<History, "replaceState">;
  private settled: Promise<Signed> | undefined;

  constructor(options: {
    config: CognitoConfig;
    client?: OidcClient;
    location?: Pick<Location, "href" | "assign">;
    history?: Pick<History, "replaceState">;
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
      });
    this.location = options.location ?? window.location;
    this.history = options.history ?? window.history;
  }

  async getSession(): Promise<Session | null> {
    return (await this.settle())?.session ?? null;
  }

  /** Redirects to the hosted sign-in page; a member id is ignored (the dev stand-in's choice only). */
  async signIn(_options?: { memberId?: string }): Promise<Session> {
    await this.client.signinRedirect();
    // The page navigates away; this never settles in a browser.
    return new Promise<Session>(() => {});
  }

  async signOut(): Promise<void> {
    await this.client.removeUser();
    this.settled = Promise.resolve(null);
    const { domain, clientId, redirectUri } = this.config;
    this.location.assign(`${domain}/logout?client_id=${encodeURIComponent(clientId)}&logout_uri=${encodeURIComponent(redirectUri)}`);
  }

  async listSignInChoices(): Promise<SignInChoice[]> {
    const signed = await this.settle();
    return signed ? [signed.choice] : [];
  }

  /** Finish a sign-in redirect if this page load is one, then read (and refresh) the stored user. Runs once. */
  private settle(): Promise<Signed> {
    this.settled ??= this.load();
    return this.settled;
  }

  private async load(): Promise<Signed> {
    const url = new URL(this.location.href);
    const params = url.searchParams;
    if ((params.has("code") || params.has("error")) && params.has("state")) {
      try {
        await this.client.signinCallback(url.toString());
      } catch {
        // A refused sign-in (for example, an account not linked to a member) is just signed out.
      }
      url.search = "";
      this.history.replaceState(null, "", url.toString());
    }
    let user = await this.client.getUser();
    if (user?.expired) {
      const stored = user;
      try {
        user = await this.client.signinSilent();
      } catch (error) {
        // Cognito refused the refresh token (revoked, expired, rotated away): sign out.
        // Anything else (offline, a timeout) keeps the stored sign-in for the next load to retry.
        if (!(error instanceof ErrorResponse)) return sessionFromClaims(stored.profile);
        await this.client.removeUser();
        return null;
      }
    }
    return user ? sessionFromClaims(user.profile) : null;
  }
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
