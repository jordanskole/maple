import { PLACEHOLDER_MEMBERS, permissionsForRole } from "@maple/schema";
import { ErrorResponse } from "oidc-client-ts";
import { describe, expect, it, vi } from "vitest";
import { CLAIMS } from "./aws/claims.js";
import { CognitoIdentityProvider, resolveProviderKind, sessionFromClaims, type OidcClient } from "./cognito-provider.js";

const parent = PLACEHOLDER_MEMBERS[0]!;
const parentClaims = {
  sub: "cognito-sub",
  [CLAIMS.memberId]: parent.id,
  [CLAIMS.householdId]: parent.householdId,
  [CLAIMS.role]: parent.role,
  [CLAIMS.displayName]: parent.displayName,
};
const config = {
  authority: "https://cognito-idp.us-east-2.amazonaws.com/pool",
  clientId: "cid",
  domain: "https://d.example",
  redirectUri: "http://localhost:3000/",
};

type StoredUser = { profile: Record<string, unknown>; expired?: boolean } | null;

function fakeClient(options: { user?: StoredUser; callback?: () => Promise<unknown>; silent?: () => Promise<StoredUser> } = {}) {
  let user: StoredUser = options.user ?? null;
  const client = {
    signinRedirect: vi.fn(async () => {}),
    signinCallback: vi.fn(async () => {
      await (options.callback ?? (async () => {}))();
      user = { profile: parentClaims };
      return user;
    }),
    getUser: vi.fn(async () => user),
    signinSilent: vi.fn(async () => (options.silent ? options.silent() : null)),
    removeUser: vi.fn(async () => {
      user = null;
    }),
  } satisfies OidcClient;
  return client;
}

function browser(href: string) {
  return {
    location: { href, assign: vi.fn() },
    history: { replaceState: vi.fn() },
  };
}

describe("sessionFromClaims", () => {
  it("builds the session and choice from the maple claims, with permissions from the role", () => {
    const result = sessionFromClaims(parentClaims);
    expect(result?.session).toEqual({
      memberId: parent.id,
      householdId: parent.householdId,
      role: "parent",
      permissions: permissionsForRole("parent"),
    });
    expect(result?.choice).toEqual({ memberId: parent.id, displayName: parent.displayName, role: "parent" });
  });

  it("returns null when a claim is missing", () => {
    const { [CLAIMS.memberId]: _omitted, ...rest } = parentClaims;
    expect(sessionFromClaims(rest)).toBeNull();
  });

  it("returns null for a role that is not known", () => {
    expect(sessionFromClaims({ ...parentClaims, [CLAIMS.role]: "admin" })).toBeNull();
  });

  it("returns null for a member id that is not a UUID", () => {
    expect(sessionFromClaims({ ...parentClaims, [CLAIMS.memberId]: "cognito-sub" })).toBeNull();
  });
});

describe("CognitoIdentityProvider", () => {
  it("finishes the sign-in redirect once, even when the session and choices are read together", async () => {
    let release!: () => void;
    const client = fakeClient({ callback: () => new Promise<void>((resolve) => (release = resolve)) });
    const env = browser("http://localhost:3000/?code=c&state=s");
    const provider = new CognitoIdentityProvider({ config, client, ...env });

    const both = Promise.all([provider.getSession(), provider.listSignInChoices()]);
    await Promise.resolve();
    release();
    const [session, choices] = await both;

    expect(session?.memberId).toBe(parent.id);
    expect(choices[0]?.memberId).toBe(session?.memberId);
    expect(client.signinCallback).toHaveBeenCalledTimes(1);
    expect(env.history.replaceState).toHaveBeenCalledWith(null, "", "http://localhost:3000/");
  });

  it("treats a return with an error as signed out, cleans the URL, and does not redirect again", async () => {
    const client = fakeClient({ callback: () => Promise.reject(new Error("access_denied")) });
    const env = browser("http://localhost:3000/?error=access_denied&error_description=x&state=s");
    const provider = new CognitoIdentityProvider({ config, client, ...env });

    await expect(provider.getSession()).resolves.toBeNull();
    expect(env.history.replaceState).toHaveBeenCalledWith(null, "", "http://localhost:3000/");
    expect(client.signinRedirect).not.toHaveBeenCalled();
  });

  it("refreshes an expired token silently and stays signed in", async () => {
    const client = fakeClient({
      user: { profile: parentClaims, expired: true },
      silent: async () => ({ profile: parentClaims }),
    });
    const provider = new CognitoIdentityProvider({ config, client, ...browser("http://localhost:3000/") });
    expect((await provider.getSession())?.memberId).toBe(parent.id);
    expect(client.signinSilent).toHaveBeenCalledTimes(1);
  });

  it("signs out locally when Cognito refuses the refresh token", async () => {
    const client = fakeClient({
      user: { profile: parentClaims, expired: true },
      silent: () => Promise.reject(new ErrorResponse({ error: "invalid_grant" })),
    });
    const provider = new CognitoIdentityProvider({ config, client, ...browser("http://localhost:3000/") });
    await expect(provider.getSession()).resolves.toBeNull();
    expect(client.removeUser).toHaveBeenCalled();
  });

  it("keeps the stored sign-in when the refresh fails for a network reason", async () => {
    const client = fakeClient({
      user: { profile: parentClaims, expired: true },
      silent: () => Promise.reject(new TypeError("Failed to fetch")),
    });
    const provider = new CognitoIdentityProvider({ config, client, ...browser("http://localhost:3000/") });
    expect((await provider.getSession())?.memberId).toBe(parent.id);
    expect(client.removeUser).not.toHaveBeenCalled();
  });

  it("offers no choices when nobody is signed in", async () => {
    const provider = new CognitoIdentityProvider({ config, client: fakeClient(), ...browser("http://localhost:3000/") });
    await expect(provider.listSignInChoices()).resolves.toEqual([]);
    await expect(provider.getSession()).resolves.toBeNull();
  });

  it("redirects to the hosted page to sign in", async () => {
    const client = fakeClient();
    const provider = new CognitoIdentityProvider({ config, client, ...browser("http://localhost:3000/") });
    void provider.signIn({ memberId: parent.id });
    await vi.waitFor(() => expect(client.signinRedirect).toHaveBeenCalledTimes(1));
  });

  it("signs out at Cognito's logout endpoint", async () => {
    const client = fakeClient({ user: { profile: parentClaims } });
    const env = browser("http://localhost:3000/");
    const provider = new CognitoIdentityProvider({ config, client, ...env });
    await provider.signOut();
    expect(client.removeUser).toHaveBeenCalled();
    expect(env.location.assign).toHaveBeenCalledWith(
      "https://d.example/logout?client_id=cid&logout_uri=http%3A%2F%2Flocalhost%3A3000%2F",
    );
  });
});

describe("resolveProviderKind", () => {
  it("defaults to the dev picker in development", () => {
    expect(resolveProviderKind(undefined, false)).toBe("dev");
    expect(resolveProviderKind("", false)).toBe("dev");
  });

  it("refuses to fall back to the dev picker in a production build", () => {
    expect(() => resolveProviderKind(undefined, true)).toThrow(/VITE_IDENTITY_PROVIDER/);
    expect(() => resolveProviderKind("", true)).toThrow(/VITE_IDENTITY_PROVIDER/);
  });

  it("uses the provider named explicitly", () => {
    expect(resolveProviderKind("cognito", true)).toBe("cognito");
    expect(resolveProviderKind("dev", false)).toBe("dev");
  });

  it("refuses an unknown provider", () => {
    expect(() => resolveProviderKind("auth0", false)).toThrow(/dev or cognito, not auth0/);
  });
});
