import { createApiClient, SessionChangedError, type IdentityProvider } from "@maple/identity";
import { SessionSchema } from "@maple/schema";
import { describe, expect, it, vi } from "vitest";
import { createSessionStore, type SessionBackend } from "./sessionStore";

const HOUSEHOLD = "0190a000-0000-7000-8000-0000000000ff";
const PARENT = "0190a000-0000-7000-8000-000000000001";
const KID = "0190a000-0000-7000-8000-000000000002";
const NAMES: Record<string, string> = { [PARENT]: "Parent A", [KID]: "Kid 1" };
const choices = Object.entries(NAMES).map(([memberId, displayName]) => ({ memberId, displayName }));

const identityOf = (memberId: string) => ({ memberId, householdId: HOUSEHOLD, displayName: NAMES[memberId]! });

function fakeProvider(signedInAs: string | null) {
  let current = signedInAs;
  return {
    getIdentity: vi.fn(async () => (current ? identityOf(current) : null)),
    signIn: vi.fn(async (options?: { memberId?: string }) => identityOf((current = options!.memberId!))),
    signOut: vi.fn(async (options?: { memberId?: string }) => {
      if (!options?.memberId || options.memberId === current) current = null;
    }),
    listSignInChoices: vi.fn(async () => choices),
    authHeaders: vi.fn(async (memberId: string): Promise<Record<string, string>> => {
      if (memberId !== current) throw new SessionChangedError();
      return { "x-member": memberId };
    }),
  } satisfies IdentityProvider;
}

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
const unauthenticated = () => json(401, { error: { code: "UNAUTHENTICATED", message: "Sign in to continue." } });

/** Answers GET /v1/me for whoever the request says it is. */
const answerMe: typeof fetch = async (_url, init) => {
  const memberId = new Headers(init?.headers).get("x-member");
  if (!memberId) return unauthenticated();
  return json(200, { ...identityOf(memberId), roleNames: ["any"], permissions: [`only:${NAMES[memberId]}@self`] });
};

function setup(signedInAs: string | null, options: { fetch?: typeof fetch } = {}) {
  const provider = fakeProvider(signedInAs);
  const fetch = vi.fn(options.fetch ?? answerMe);
  const clients: ReturnType<SessionBackend["openApi"]>[] = [];
  const clearCache = vi.fn(() => void log.push("clear"));
  const log: string[] = [];
  const api = { open: false };
  const store = createSessionStore({
    connect: () => ({
      provider,
      openApi: ({ memberId, ...events }) => {
        const client = createApiClient({ baseUrl: "", authHeaders: () => provider.authHeaders(memberId), ...events, fetch });
        clients.push(client);
        api.open = true;
        return client;
      },
      closeApi: () => void (api.open = false),
    }),
    clearCache,
  });
  store.subscribe(() => log.push(store.getState().status));
  const reached = (status: string) => vi.waitFor(() => expect(store.getState().status).toBe(status));
  return { store, provider, fetch, clients, api, clearCache, log, reached };
}

describe("createSessionStore", () => {
  it("offers the choices when nobody is signed in, without calling the API", async () => {
    const { store, fetch } = setup(null);
    await store.start();
    expect(store.getState()).toEqual({ status: "signed-out", choices });
    expect(fetch).not.toHaveBeenCalled();
  });

  it("takes the permissions and the name from GET /v1/me", async () => {
    const renamed: typeof globalThis.fetch = async () =>
      json(200, { ...identityOf(PARENT), displayName: "New name", roleNames: ["parent"], permissions: ["read:member@household"] });
    const { store, fetch } = setup(PARENT, { fetch: renamed });
    await store.start();
    expect(fetch.mock.calls[0]?.[0]).toBe("/v1/me");
    expect(store.getState()).toEqual({
      status: "signed-in",
      session: { memberId: PARENT, householdId: HOUSEHOLD, displayName: "New name", permissions: ["read:member@household"] },
      members: [{ memberId: PARENT, displayName: "New name" }, choices[1]],
    });
  });

  it("clears the cache on sign-in, switch and sign-out, before the new session renders", async () => {
    const { store, log } = setup(null);
    await store.start();
    log.length = 0;

    await store.signIn(PARENT);
    expect(log).toEqual(["loading", "clear", "signed-in"]);
    log.length = 0;

    await store.signIn(KID);
    expect(log).toEqual(["loading", "clear", "signed-in"]);
    expect(store.getState()).toMatchObject({ session: { memberId: KID, permissions: ["only:Kid 1@self"] } });
    log.length = 0;

    await store.signOut();
    expect(log).toEqual(["clear", "signed-out"]);
  });

  it("signs out on a 401 from /v1/me", async () => {
    const { store, provider, reached } = setup(PARENT, { fetch: async () => unauthenticated() });
    await store.start();
    await reached("signed-out");
    expect(provider.signOut).toHaveBeenCalledTimes(1);
  });

  it("signs out once when several later requests get a 401 together", async () => {
    const { store, provider, fetch, clients, reached } = setup(PARENT);
    await store.start();
    fetch.mockImplementation(async () => unauthenticated());
    await Promise.allSettled([1, 2, 3].map(() => clients[0]!.request("GET", "/v1/members", { schema: SessionSchema })));
    await reached("signed-out");
    expect(provider.signOut).toHaveBeenCalledTimes(1);
  });

  it("ignores a 401 for a session that was switched away from", async () => {
    const { store, provider, fetch, clients } = setup(PARENT);
    await store.start();
    let answer!: (response: Response) => void;
    fetch.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
    const late = clients[0]!.request("GET", "/v1/members", { schema: SessionSchema });
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));

    await store.signIn(KID);
    answer(unauthenticated());
    await expect(late).rejects.toMatchObject({ status: 401 });

    expect(provider.signOut).not.toHaveBeenCalled();
    expect(store.getState()).toMatchObject({ status: "signed-in", session: { memberId: KID } });
  });

  it("ignores a 401 that arrives after signing out and in again as the same person", async () => {
    const { store, provider, fetch, clients } = setup(PARENT);
    await store.start();
    let answer!: (response: Response) => void;
    fetch.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
    const late = clients[0]!.request("GET", "/v1/members", { schema: SessionSchema });
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));

    await store.signOut();
    await store.signIn(PARENT);
    answer(unauthenticated());
    await expect(late).rejects.toMatchObject({ status: 401 });

    expect(provider.signOut).toHaveBeenCalledTimes(1);
    expect(store.getState().status).toBe("signed-in");
  });

  it("says the server can't be reached, and recovers on retry", async () => {
    const { store, provider, fetch } = setup(PARENT);
    fetch.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    await store.start();
    expect(store.getState()).toEqual({ status: "unavailable", message: "Maple can't reach its server." });
    await store.retry();
    expect(store.getState().status).toBe("signed-in");
    expect(provider.signOut).not.toHaveBeenCalled();
  });

  it("shows any other refusal, with a retry, and stays signed in with the provider", async () => {
    const broken: typeof fetch = async () => json(500, { error: { code: "INTERNAL_ERROR", message: "Something went wrong." } });
    const { store, provider } = setup(PARENT, { fetch: broken });
    await store.start();
    expect(store.getState()).toEqual({ status: "unavailable", message: "Something went wrong." });
    expect(provider.signOut).not.toHaveBeenCalled();
  });

  it("shows why sign-in can't start", async () => {
    const store = createSessionStore({
      connect: () => {
        throw new Error("VITE_API_URL is not set");
      },
      clearCache: () => {},
    });
    await store.start();
    expect(store.getState()).toEqual({ status: "failed", message: "VITE_API_URL is not set" });
  });

  it("offers a way on when the sign-in page can't be opened", async () => {
    const { store, provider } = setup(null);
    await store.start();
    provider.signIn.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    await store.signIn(PARENT);
    expect(store.getState()).toEqual({ status: "failed", message: "Failed to fetch" });
    await store.retry();
    expect(store.getState()).toEqual({ status: "signed-out", choices });
  });

  it("can sign out while the API keeps failing", async () => {
    const { store, reached } = setup(PARENT, { fetch: () => Promise.reject(new TypeError("Failed to fetch")) });
    await store.start();
    await reached("unavailable");
    await store.signOut();
    expect(store.getState()).toEqual({ status: "signed-out", choices });
  });

  it("closes the API client when the session ends", async () => {
    const { store, api } = setup(PARENT);
    await store.start();
    expect(api.open).toBe(true);
    await store.signOut();
    expect(api.open).toBe(false);
  });

  it("starts again after a stop, as strict mode does", async () => {
    const { store, log } = setup(PARENT);
    const first = store.start();
    store.stop();
    await Promise.all([first, store.start()]);
    expect(store.getState()).toMatchObject({ status: "signed-in", session: { memberId: PARENT } });
    expect(log.filter((entry) => entry === "signed-in")).toHaveLength(1);
  });

  it("ignores a reply after a stop", async () => {
    const { store, fetch, log } = setup(PARENT);
    let answer!: () => void;
    fetch.mockImplementationOnce((url, init) => new Promise((resolve) => (answer = () => resolve(answerMe(url, init)))));
    const started = store.start();
    await vi.waitFor(() => expect(fetch).toHaveBeenCalled());
    store.stop();
    answer();
    await started;
    expect(log).toEqual(["loading"]);
  });

  it("ends as the last person picked when two switches are answered out of order", async () => {
    const { store, fetch } = setup(null);
    await store.start();
    const answers: (() => void)[] = [];
    fetch.mockImplementation((url, init) => new Promise((resolve) => answers.push(() => resolve(answerMe(url, init)))));
    const first = store.signIn(PARENT);
    await vi.waitFor(() => expect(answers).toHaveLength(1));
    const second = store.signIn(KID);
    await vi.waitFor(() => expect(answers).toHaveLength(2));
    answers[1]!();
    await second;
    answers[0]!();
    await first;
    expect(store.getState()).toMatchObject({ status: "signed-in", session: { memberId: KID, permissions: ["only:Kid 1@self"] } });
  });
});

describe("refresh", () => {
  const named = (displayName: string, permissions: string[] = []): Response =>
    json(200, { ...identityOf(PARENT), displayName, roleNames: [], permissions });

  async function signedIn() {
    const page = setup(PARENT);
    await page.store.start();
    page.log.length = 0;
    page.clearCache.mockClear();
    return page;
  }

  /** Answers the next request when the test says so. */
  function holdNext(fetch: Awaited<ReturnType<typeof signedIn>>["fetch"]) {
    let answer!: (response: Response) => void;
    fetch.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
    return (response: Response) => answer(response);
  }

  it("replaces the name and permissions, with the page, cache and client left alone", async () => {
    const { store, fetch, log, clearCache, clients } = await signedIn();
    fetch.mockResolvedValueOnce(named("New name", ["read:member@household"]));
    await store.refresh();
    expect(log).toEqual(["signed-in"]);
    expect(clearCache).not.toHaveBeenCalled();
    expect(clients).toHaveLength(1);
    expect(store.getState()).toEqual({
      status: "signed-in",
      session: { memberId: PARENT, householdId: HOUSEHOLD, displayName: "New name", permissions: ["read:member@household"] },
      members: [{ memberId: PARENT, displayName: "New name" }, choices[1]],
    });
  });

  it.each([
    ["the server can't be reached", () => Promise.reject(new TypeError("Failed to fetch"))],
    ["the server fails", async () => json(500, { error: { code: "INTERNAL_ERROR", message: "Something went wrong." } })],
  ])("keeps the session when %s", async (_why, respond) => {
    const { store, fetch, log } = await signedIn();
    const before = store.getState();
    fetch.mockImplementationOnce(respond);
    await store.refresh();
    expect(store.getState()).toBe(before);
    expect(log).toEqual([]);
  });

  it("ignores its answer once the person has switched", async () => {
    const { store, fetch } = await signedIn();
    const answer = holdNext(fetch);
    const refreshing = store.refresh();
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));
    await store.signIn(KID);
    answer(named("Too late"));
    await refreshing;
    expect(store.getState()).toMatchObject({ session: { memberId: KID, displayName: "Kid 1" } });
  });

  it("ignores its answer once the same person has started again", async () => {
    const { store, fetch } = await signedIn();
    const answer = holdNext(fetch);
    const refreshing = store.refresh();
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));
    await store.retry();
    answer(named("Too late"));
    await refreshing;
    expect(store.getState()).toMatchObject({ session: { displayName: "Parent A" } });
  });

  it("ends with the last one asked for when two are answered out of order", async () => {
    const { store, fetch } = await signedIn();
    const answerFirst = holdNext(fetch);
    const first = store.refresh();
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));
    fetch.mockResolvedValueOnce(named("Second"));
    await store.refresh();
    answerFirst(named("First"));
    await first;
    expect(store.getState()).toMatchObject({ session: { displayName: "Second" } });
  });

  it("ignores an answer about someone else", async () => {
    const { store, fetch } = await signedIn();
    fetch.mockResolvedValueOnce(json(200, { ...identityOf(KID), roleNames: [], permissions: [] }));
    await store.refresh();
    expect(store.getState()).toMatchObject({ session: { memberId: PARENT } });
  });

  it("signs out on a 401", async () => {
    const { store, provider, fetch, reached } = await signedIn();
    fetch.mockResolvedValueOnce(unauthenticated());
    await store.refresh();
    await reached("signed-out");
    expect(provider.signOut).toHaveBeenCalledTimes(1);
  });

  it("starts again as the new person when another tab switched", async () => {
    const { store, provider } = await signedIn();
    await provider.signIn({ memberId: KID });
    await store.refresh();
    await vi.waitFor(() => expect(store.getState()).toMatchObject({ status: "signed-in", session: { memberId: KID } }));
    expect(provider.signOut).not.toHaveBeenCalled();
  });

  it("does nothing with nobody signed in", async () => {
    const { store, fetch } = setup(null);
    await store.start();
    await store.refresh();
    expect(fetch).not.toHaveBeenCalled();
  });
});
