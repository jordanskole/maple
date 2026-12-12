import { PLACEHOLDER_MEMBERS } from "@maple/schema";
import { ErrorResponse } from "oidc-client-ts";
import { describe, expect, it, vi } from "vitest";
import { CLAIMS } from "./aws/claims.js";
import { CognitoIdentityProvider, identityFromClaims, resolveProviderKind, type OidcClient, type SignInLock } from "./cognito-provider.js";
import { SessionChangedError } from "./provider.js";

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

/** What the browser keeps; two clients given the same one are two tabs. */
type Stored = { user: StoredUser };

function fakeClient(options: { user?: StoredUser; stored?: Stored; callback?: () => Promise<unknown>; silent?: () => Promise<StoredUser> } = {}) {
  const stored = options.stored ?? { user: options.user ?? null };
  const client = {
    signinRedirect: vi.fn(async () => {}),
    signinCallback: vi.fn(async () => {
      await (options.callback ?? (async () => {}))();
      stored.user = { profile: parentClaims };
      return stored.user;
    }),
    getUser: vi.fn(async () => stored.user),
    signinSilent: vi.fn(async () => {
      stored.user = options.silent ? await options.silent() : null;
      return stored.user;
    }),
    removeUser: vi.fn(async () => {
      stored.user = null;
    }),
  } satisfies OidcClient;
  return client;
}

/** One at a time, as navigator.locks does for every tab of the app. */
function signInLock(): SignInLock {
  let last: Promise<unknown> = Promise.resolve();
  return (run) => {
    const next = last.then(run);
    last = next.catch(() => {});
    return next;
  };
}

function browser(href: string, lock = signInLock()) {
  return {
    lock,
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
    expect(await providerFor(client).authHeaders(parent.id)).toEqual({ authorization: "Bearer token-1" });
    expect(client.signinSilent).not.toHaveBeenCalled();
  });

  it("refuses when signed out", async () => {
    await expect(providerFor(fakeClient()).authHeaders(parent.id)).rejects.toBeInstanceOf(SessionChangedError);
  });

  it("ten authHeaders calls with an expired token refresh once", async () => {
    let finish!: () => void;
    const client = fakeClient({
      user: { ...signedIn, expired: true },
      silent: () => new Promise((resolve) => (finish = () => resolve(refreshed))),
    });
    const provider = providerFor(client);
    const ten = Promise.all(Array.from({ length: 10 }, () => provider.authHeaders(parent.id)));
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
    expect(await provider.authHeaders(parent.id)).toEqual({ authorization: "Bearer token-1" });
    user.expired = true;
    expect(await provider.authHeaders(parent.id)).toEqual({ authorization: "Bearer token-2" });
    expect(client.signinSilent).toHaveBeenCalledTimes(1);
  });

  it("refreshes a token about to expire, so it can't expire on the way", async () => {
    const client = fakeClient({ user: { ...signedIn, expired: false, expires_in: 5 }, silent: async () => refreshed });
    expect(await providerFor(client).authHeaders(parent.id)).toEqual({ authorization: "Bearer token-2" });
  });

  it("fails on a network problem, keeping the sign-in, and tries again on the next call", async () => {
    const silent = vi.fn<() => Promise<StoredUser>>().mockRejectedValueOnce(new TypeError("Failed to fetch")).mockResolvedValue(refreshed);
    const client = fakeClient({ user: { ...signedIn, expired: true }, silent });
    const provider = providerFor(client);
    await expect(provider.authHeaders(parent.id)).rejects.toThrow("Failed to fetch");
    expect(client.removeUser).not.toHaveBeenCalled();
    expect(await provider.authHeaders(parent.id)).toEqual({ authorization: "Bearer token-2" });
  });

  it("refuses once Cognito refuses the refresh token", async () => {
    const client = fakeClient({
      user: { ...signedIn, expired: true },
      silent: () => Promise.reject(new ErrorResponse({ error: "invalid_grant" })),
    });
    await expect(providerFor(client).authHeaders(parent.id)).rejects.toBeInstanceOf(SessionChangedError);
    expect(client.removeUser).toHaveBeenCalledTimes(1);
  });

  it("stays signed out when a refresh was under way at sign-out", async () => {
    let finish!: () => void;
    const client = fakeClient({
      user: { ...signedIn, expired: true },
      silent: () => new Promise((resolve) => (finish = () => resolve(refreshed))),
    });
    const provider = providerFor(client);
    const headers = provider.authHeaders(parent.id);
    await vi.waitFor(() => expect(client.signinSilent).toHaveBeenCalled());
    const signOut = provider.signOut();
    finish();
    await Promise.all([headers, signOut]);
    await expect(provider.authHeaders(parent.id)).rejects.toBeInstanceOf(SessionChangedError);
  });
});

describe("CognitoIdentityProvider in two tabs", () => {
  const kid = PLACEHOLDER_MEMBERS[2]!;
  const kidClaims = { [CLAIMS.memberId]: kid.id, [CLAIMS.householdId]: kid.householdId, [CLAIMS.displayName]: kid.displayName };
  const parentUser = { profile: parentClaims, id_token: "parent-1" };
  const kidUser = { profile: kidClaims, id_token: "kid-1" };
  const expired = { ...parentUser, expired: true };
  const tab = (client: OidcClient, lock?: SignInLock) =>
    new CognitoIdentityProvider({ config, client, ...browser("http://localhost:3000/", lock) });

  it("sends no one else's token after another tab signs in as someone else or signs out", async () => {
    const stored: Stored = { user: parentUser };
    const provider = tab(fakeClient({ stored }));
    expect((await provider.getIdentity())?.memberId).toBe(parent.id);

    stored.user = kidUser;
    await expect(provider.authHeaders(parent.id)).rejects.toBeInstanceOf(SessionChangedError);
    expect((await provider.getIdentity())?.memberId).toBe(kid.id);
    expect(await provider.authHeaders(kid.id)).toEqual({ authorization: "Bearer kid-1" });

    stored.user = null;
    await expect(provider.authHeaders(kid.id)).rejects.toBeInstanceOf(SessionChangedError);
    expect(await provider.getIdentity()).toBeNull();
  });

  it("refuses when the refreshed sign-in is someone else's", async () => {
    const client = fakeClient({ user: expired, silent: async () => kidUser });
    await expect(tab(client).authHeaders(parent.id)).rejects.toBeInstanceOf(SessionChangedError);
  });

  it("signing out one member leaves someone else's sign-in alone, without leaving the page", async () => {
    const client = fakeClient({ user: kidUser });
    const env = browser("http://localhost:3000/");
    const provider = new CognitoIdentityProvider({ config, client, ...env });
    await provider.signOut({ memberId: parent.id });
    expect(client.removeUser).not.toHaveBeenCalled();
    expect(env.location.assign).not.toHaveBeenCalled();
    await provider.signOut({ memberId: kid.id });
    expect(client.removeUser).toHaveBeenCalledTimes(1);
    expect(env.location.assign).toHaveBeenCalledTimes(1);
  });

  it("uses the newer sign-in when Cognito refuses a refresh that another tab already made", async () => {
    const stored: Stored = { user: expired };
    const client = fakeClient({ stored });
    client.signinSilent.mockImplementation(async () => {
      stored.user = { ...parentUser, id_token: "parent-2" };
      throw new ErrorResponse({ error: "invalid_grant" });
    });
    expect(await tab(client).authHeaders(parent.id)).toEqual({ authorization: "Bearer parent-2" });
    expect(client.removeUser).not.toHaveBeenCalled();
  });

  it("refreshes once when two tabs need it together", async () => {
    const stored: Stored = { user: expired };
    const silent = async () => ({ ...parentUser, id_token: "parent-2" });
    const [first, second] = [fakeClient({ stored, silent }), fakeClient({ stored, silent })];
    const lock = signInLock();
    const headers = await Promise.all([tab(first, lock).authHeaders(parent.id), tab(second, lock).authHeaders(parent.id)]);
    expect(headers).toEqual([{ authorization: "Bearer parent-2" }, { authorization: "Bearer parent-2" }]);
    expect(first.signinSilent.mock.calls.length + second.signinSilent.mock.calls.length).toBe(1);
  });

  it("a refresh in one tab can't bring back a sign-in that another tab ends", async () => {
    const stored: Stored = { user: expired };
    let finish!: () => void;
    const refreshing = fakeClient({ stored, silent: () => new Promise((resolve) => (finish = () => resolve(parentUser))) });
    const lock = signInLock();
    const headers = tab(refreshing, lock).authHeaders(parent.id);
    await vi.waitFor(() => expect(refreshing.signinSilent).toHaveBeenCalled());
    const signOut = tab(fakeClient({ stored }), lock).signOut();
    finish();
    await Promise.all([headers, signOut]);
    expect(stored.user).toBeNull();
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
