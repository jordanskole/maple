import { CLAIMS, CognitoIdentityProvider, createApiClient, DevIdentityProvider, SessionChangedError, type IdentityProvider } from "@maple/identity";
import { PLACEHOLDER_MEMBERS, SessionSchema } from "@maple/schema";
import { describe, expect, it, vi } from "vitest";
import { createSessionStore, type SessionBackend } from "./sessionStore";

// The stored sign-in is shared by every tab, so another tab can change it under a session. Run against both real providers.
const PARENT = PLACEHOLDER_MEMBERS[0]!;
const KID = PLACEHOLDER_MEMBERS[2]!;
type Person = (typeof PLACEHOLDER_MEMBERS)[number];
type Tab = { provider: IdentityProvider; /** Another tab signs in as this person, or signs out. */ otherTab(person: Person | null): void };

function devTab(): Tab {
  const values = new Map<string, string>();
  const key = "maple.dev.memberId";
  return {
    provider: new DevIdentityProvider({
      storage: {
        getItem: (name) => values.get(name) ?? null,
        setItem: (name, value) => void values.set(name, value),
        removeItem: (name) => void values.delete(name),
      },
    }),
    otherTab: (person) => void (person ? values.set(key, person.id) : values.delete(key)),
  };
}

function cognitoTab(): Tab {
  let user: { profile: Record<string, unknown>; id_token: string } | null = null;
  return {
    provider: new CognitoIdentityProvider({
      config: { authority: "https://a.example", clientId: "c", domain: "https://d.example", redirectUri: "http://localhost:3000/" },
      client: {
        signinRedirect: async () => {},
        signinCallback: async () => {},
        getUser: async () => user,
        signinSilent: async () => user,
        removeUser: async () => void (user = null),
      },
      location: { href: "http://localhost:3000/", assign: () => {}, replace: () => {} },
      history: { replaceState: () => {} },
      lock: (run) => run(),
    }),
    otherTab(person) {
      user = person && {
        id_token: person.id,
        profile: { [CLAIMS.memberId]: person.id, [CLAIMS.householdId]: person.householdId, [CLAIMS.displayName]: person.displayName },
      };
    },
  };
}

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
const unauthenticated = () => json(401, { error: { code: "UNAUTHENTICATED", message: "Sign in to continue." } });

/** Answers as the API does, for whoever the headers say. */
const answer: typeof globalThis.fetch = async (_url, init) => {
  const headers = new Headers(init?.headers);
  const id = headers.get("x-maple-dev-member") ?? headers.get("authorization")?.replace("Bearer ", "");
  const person = PLACEHOLDER_MEMBERS.find((member) => member.id === id);
  if (!person) return unauthenticated();
  return json(200, { memberId: person.id, householdId: person.householdId, displayName: person.displayName, roleNames: [], permissions: [] });
};

describe.each([
  ["dev", devTab],
  ["cognito", cognitoTab],
])("a session whose sign-in another tab changed (%s)", (_name, openTab) => {
  async function signedInAsKid() {
    const { provider, otherTab } = openTab();
    otherTab(KID);
    const signOut = vi.spyOn(provider, "signOut");
    const fetch = vi.fn(answer);
    let client!: ReturnType<SessionBackend["openApi"]>;
    const store = createSessionStore({
      connect: () => ({
        provider,
        openApi: ({ memberId, ...events }) =>
          (client = createApiClient({ baseUrl: "", authHeaders: () => provider.authHeaders(memberId), ...events, fetch })),
        closeApi: () => {},
      }),
      clearCache: () => {},
      onMember: () => {},
    });
    await store.start();
    expect(store.getState()).toMatchObject({ status: "signed-in", session: { memberId: KID.id } });
    const request = client.request.bind(client);
    const act = () => request("POST", "/v1/members", { schema: SessionSchema, body: {} });
    const actions = () => fetch.mock.calls.filter(([url]) => url === "/v1/members").length;
    return { store, otherTab, signOut, fetch, act, actions };
  }

  const isParent = { status: "signed-in", session: { memberId: PARENT.id, displayName: PARENT.displayName } };

  it("sends nothing and restarts once as the new person, who stays signed in", async () => {
    const { store, otherTab, signOut, fetch, act, actions } = await signedInAsKid();
    otherTab(PARENT);
    const results = await Promise.allSettled([act(), act(), act()]);
    for (const result of results) expect(result).toMatchObject({ status: "rejected", reason: expect.any(SessionChangedError) });
    await vi.waitFor(() => expect(store.getState()).toMatchObject(isParent));
    expect(actions()).toBe(0);
    expect(fetch).toHaveBeenCalledTimes(2); // one /v1/me for each person
    expect(signOut).not.toHaveBeenCalled();
  });

  it("goes to signed out when another tab signed out", async () => {
    const { store, otherTab, signOut, act, actions } = await signedInAsKid();
    otherTab(null);
    await expect(act()).rejects.toBeInstanceOf(SessionChangedError);
    await vi.waitFor(() => expect(store.getState().status).toBe("signed-out"));
    expect(actions()).toBe(0);
    expect(signOut).not.toHaveBeenCalled();
  });

  it("a late 401 does not remove the new person's sign-in", async () => {
    const { store, otherTab, fetch, act } = await signedInAsKid();
    let reply!: (response: Response) => void;
    fetch.mockImplementationOnce(() => new Promise((resolve) => (reply = resolve)));
    const late = act();
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));
    otherTab(PARENT);
    reply(unauthenticated());
    await expect(late).rejects.toMatchObject({ status: 401 });
    await vi.waitFor(() => expect(store.getState()).toMatchObject(isParent));
  });

  it("a 401 removes the sign-in when it is still the session's", async () => {
    const { store, fetch, act } = await signedInAsKid();
    fetch.mockImplementationOnce(async () => unauthenticated());
    await expect(act()).rejects.toMatchObject({ status: 401 });
    await vi.waitFor(() => expect(store.getState().status).toBe("signed-out"));
  });

  it("recheck restarts an idle tab, and does nothing when the person is the same", async () => {
    const { store, otherTab, fetch } = await signedInAsKid();
    await store.recheck();
    expect(fetch).toHaveBeenCalledTimes(1);
    otherTab(PARENT);
    await store.recheck();
    expect(store.getState()).toMatchObject(isParent);
  });
});
