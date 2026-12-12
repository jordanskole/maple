import { PLACEHOLDER_MEMBERS } from "@maple/schema";
import { ErrorResponse } from "oidc-client-ts";
import { describe, expect, it, vi } from "vitest";
import { CLAIMS } from "./aws/claims.js";
import { CognitoIdentityProvider, identityFromClaims, resolveProviderKind, type OidcClient } from "./cognito-provider.js";

const parent = PLACEHOLDER_MEMBERS[0]!;
const parentClaims = {
  sub: "cognito-sub",
  [CLAIMS.memberId]: parent.id,
  [CLAIMS.householdId]: parent.householdId,
  [CLAIMS.displayName]: parent.displayName,
};
const config = {
  authority: "https://cognito-idp.us-east-2.amazonaws.com/pool",
  clientId: "cid",
  domain: "https://d.example",
  redirectUri: "http://localhost:3000/",
};

type StoredUser = { profile: Record<string, unknown>; id_token?: string; expired?: boolean; expires_in?: number } | null;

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
    signinSilent: vi.fn(async () => {
      user = options.silent ? await options.silent() : null;
      return user;
    }),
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

const parentIdentity = { memberId: parent.id, householdId: parent.householdId, displayName: parent.displayName };

describe("identityFromClaims", () => {
  it("reads the identity without a role claim", () => {
    expect(identityFromClaims(parentClaims)).toEqual(parentIdentity);
  });

  it("ignores the role claim that older tokens carry, whatever it says", () => {
    expect(identityFromClaims({ ...parentClaims, "maple:role": "parent" })).toEqual(parentIdentity);
    expect(identityFromClaims({ ...parentClaims, "maple:role": "admin" })).toEqual(parentIdentity);
  });

  it("returns null when a claim is missing", () => {
    const { [CLAIMS.memberId]: _omitted, ...rest } = parentClaims;
    expect(identityFromClaims(rest)).toBeNull();
  });

  it("returns null for a member id that is not a UUID", () => {
    expect(identityFromClaims({ ...parentClaims, [CLAIMS.memberId]: "cognito-sub" })).toBeNull();
  });
});

describe("CognitoIdentityProvider", () => {
  it("finishes the sign-in redirect once, even when the identity and choices are read together", async () => {
    let release!: () => void;
    const client = fakeClient({ callback: () => new Promise<void>((resolve) => (release = resolve)) });
    const env = browser("http://localhost:3000/?code=c&state=s");
    const provider = new CognitoIdentityProvider({ config, client, ...env });

    const both = Promise.all([provider.getIdentity(), provider.listSignInChoices()]);
    await Promise.resolve();
    release();
    const [identity, choices] = await both;

    expect(identity?.memberId).toBe(parent.id);
    expect(choices[0]?.memberId).toBe(identity?.memberId);
    expect(client.signinCallback).toHaveBeenCalledTimes(1);
    expect(env.history.replaceState).toHaveBeenCalledWith(null, "", "http://localhost:3000/");
  });

  it("treats a return with an error as signed out, cleans the URL, and does not redirect again", async () => {
    const client = fakeClient({ callback: () => Promise.reject(new Error("access_denied")) });
    const env = browser("http://localhost:3000/?error=access_denied&error_description=x&state=s");
    const provider = new CognitoIdentityProvider({ config, client, ...env });

    await expect(provider.getIdentity()).resolves.toBeNull();
    expect(env.history.replaceState).toHaveBeenCalledWith(null, "", "http://localhost:3000/");
    expect(client.signinRedirect).not.toHaveBeenCalled();
  });

  it("refreshes an expired token silently and stays signed in", async () => {
    const client = fakeClient({
      user: { profile: parentClaims, expired: true },
      silent: async () => ({ profile: parentClaims }),
    });
    const provider = new CognitoIdentityProvider({ config, client, ...browser("http://localhost:3000/") });
    expect((await provider.getIdentity())?.memberId).toBe(parent.id);
    expect(client.signinSilent).toHaveBeenCalledTimes(1);
  });

  it("signs out locally when Cognito refuses the refresh token", async () => {
    const client = fakeClient({
      user: { profile: parentClaims, expired: true },
      silent: () => Promise.reject(new ErrorResponse({ error: "invalid_grant" })),
    });
    const provider = new CognitoIdentityProvider({ config, client, ...browser("http://localhost:3000/") });
    await expect(provider.getIdentity()).resolves.toBeNull();
    expect(client.removeUser).toHaveBeenCalled();
  });

  it("keeps the stored sign-in when the refresh fails for a network reason", async () => {
    const client = fakeClient({
      user: { profile: parentClaims, expired: true },
      silent: () => Promise.reject(new TypeError("Failed to fetch")),
    });
    const provider = new CognitoIdentityProvider({ config, client, ...browser("http://localhost:3000/") });
    expect((await provider.getIdentity())?.memberId).toBe(parent.id);
    expect(client.removeUser).not.toHaveBeenCalled();
  });

  it("offers no choices when nobody is signed in", async () => {
    const provider = new CognitoIdentityProvider({ config, client: fakeClient(), ...browser("http://localhost:3000/") });
    await expect(provider.listSignInChoices()).resolves.toEqual([]);
    await expect(provider.getIdentity()).resolves.toBeNull();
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

describe("CognitoIdentityProvider.authHeaders", () => {
  const signedIn = { profile: parentClaims, id_token: "token-1" };
  const refreshed = { profile: parentClaims, id_token: "token-2" };
  const providerFor = (client: OidcClient) =>
    new CognitoIdentityProvider({ config, client, ...browser("http://localhost:3000/") });

  it("authHeaders returns the ID token as a bearer token", async () => {
    const client = fakeClient({ user: signedIn });
    expect(await providerFor(client).authHeaders()).toEqual({ authorization: "Bearer token-1" });
    expect(client.signinSilent).not.toHaveBeenCalled();
  });

  it("is empty when signed out", async () => {
    expect(await providerFor(fakeClient()).authHeaders()).toEqual({});
  });

  it("ten authHeaders calls with an expired token refresh once", async () => {
    let finish!: () => void;
    const client = fakeClient({
      user: { ...signedIn, expired: true },
      silent: () => new Promise((resolve) => (finish = () => resolve(refreshed))),
    });
    const provider = providerFor(client);
    const ten = Promise.all(Array.from({ length: 10 }, () => provider.authHeaders()));
    await vi.waitFor(() => expect(client.signinSilent).toHaveBeenCalled());
    finish();
    expect(await ten).toEqual(Array.from({ length: 10 }, () => ({ authorization: "Bearer token-2" })));
    expect(client.signinSilent).toHaveBeenCalledTimes(1);
  });

  it("authHeaders refreshes a token that expired after page load", async () => {
    const user = { ...signedIn, expired: false };
    const client = fakeClient({ user, silent: async () => refreshed });
    const provider = providerFor(client);
    await provider.getIdentity();
    expect(await provider.authHeaders()).toEqual({ authorization: "Bearer token-1" });
    user.expired = true;
    expect(await provider.authHeaders()).toEqual({ authorization: "Bearer token-2" });
    expect(client.signinSilent).toHaveBeenCalledTimes(1);
  });

  it("refreshes a token about to expire, so it can't expire on the way", async () => {
    const client = fakeClient({ user: { ...signedIn, expired: false, expires_in: 5 }, silent: async () => refreshed });
    expect(await providerFor(client).authHeaders()).toEqual({ authorization: "Bearer token-2" });
  });

  it("fails on a network problem, keeping the sign-in, and tries again on the next call", async () => {
    const silent = vi.fn<() => Promise<StoredUser>>().mockRejectedValueOnce(new TypeError("Failed to fetch")).mockResolvedValue(refreshed);
    const client = fakeClient({ user: { ...signedIn, expired: true }, silent });
    const provider = providerFor(client);
    await expect(provider.authHeaders()).rejects.toThrow("Failed to fetch");
    expect(client.removeUser).not.toHaveBeenCalled();
    expect(await provider.authHeaders()).toEqual({ authorization: "Bearer token-2" });
  });

  it("is empty once Cognito refuses the refresh token", async () => {
    const client = fakeClient({
      user: { ...signedIn, expired: true },
      silent: () => Promise.reject(new ErrorResponse({ error: "invalid_grant" })),
    });
    expect(await providerFor(client).authHeaders()).toEqual({});
    expect(client.removeUser).toHaveBeenCalledTimes(1);
  });

  it("stays signed out when a refresh was under way at sign-out", async () => {
    let finish!: () => void;
    const client = fakeClient({
      user: { ...signedIn, expired: true },
      silent: () => new Promise((resolve) => (finish = () => resolve(refreshed))),
    });
    const provider = providerFor(client);
    const headers = provider.authHeaders();
    await vi.waitFor(() => expect(client.signinSilent).toHaveBeenCalled());
    const signOut = provider.signOut();
    finish();
    await Promise.all([headers, signOut]);
    expect(await provider.authHeaders()).toEqual({});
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
