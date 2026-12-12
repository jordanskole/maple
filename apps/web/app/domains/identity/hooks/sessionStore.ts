import { ApiRequestError, ApiUnreachableError, type ApiClient, type IdentityProvider, type SignInChoice } from "@maple/identity";
import { SessionSchema, type Session } from "@maple/schema";

export type SessionState =
  | { status: "loading" }
  /** Sign-in itself can't work, such as a missing setting. */
  | { status: "failed"; message: string }
  | { status: "signed-out"; choices: SignInChoice[] }
  /** Someone is signed in, but the API didn't say what they may do. */
  | { status: "unavailable"; message: string }
  | { status: "signed-in"; session: Session; members: SignInChoice[] };

export type SessionBackend = {
  provider: IdentityProvider;
  /** A new API client, for one session. */
  openApi(onUnauthenticated: () => void): ApiClient;
};

/**
 * Who is signed in and what they may do: the identity from the provider, then the permissions from `GET /v1/me`.
 * Kept out of React so the order of events can be tested.
 */
export function createSessionStore({ connect, clearCache }: { connect: () => SessionBackend; clearCache: () => void }) {
  let state: SessionState = { status: "loading" };
  let backend: SessionBackend | undefined;
  // Every start, sign-in, switch, retry and sign-out takes the next number. Anything that comes back to an older one,
  // such as a 401 for the person before, is ignored.
  let latest = 0;
  const listeners = new Set<() => void>();

  function set(next: SessionState) {
    state = next;
    for (const listener of listeners) listener();
  }

  async function begin(change?: (provider: IdentityProvider) => Promise<unknown>): Promise<void> {
    const turn = ++latest;
    const isStale = () => turn !== latest;
    try {
      backend ??= connect();
      const { provider, openApi } = backend;
      await change?.(provider);
      const [identity, choices] = await Promise.all([provider.getIdentity(), provider.listSignInChoices()]);
      if (isStale()) return;
      if (!identity) {
        clearCache();
        set({ status: "signed-out", choices });
        return;
      }

      // Takes the previous person's screens down before their cache is cleared.
      set({ status: "loading" });
      const api = openApi(() => {
        if (!isStale()) void signOut();
      });
      const session = await api.request("GET", "/v1/me", { schema: SessionSchema });
      if (isStale()) return;
      clearCache();
      const me = { memberId: session.memberId, displayName: session.displayName };
      set({
        status: "signed-in",
        session,
        members: choices.map((choice) => (choice.memberId === me.memberId ? { ...choice, ...me } : choice)),
      });
    } catch (error) {
      if (isStale()) return;
      const fromApi = error instanceof ApiRequestError || error instanceof ApiUnreachableError;
      set({ status: fromApi ? "unavailable" : "failed", message: error instanceof Error ? error.message : String(error) });
    }
  }

  const signOut = () => begin((provider) => provider.signOut());

  return {
    getState: () => state,
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    start: () => begin(),
    /** Ignore whatever is still under way. */
    stop() {
      latest++;
    },
    retry: () => begin(),
    /** Sign in, or switch, to a member; a provider with its own sign-in page ignores the id. */
    signIn: (memberId?: string) => begin((provider) => provider.signIn({ memberId })),
    signOut,
  };
}
