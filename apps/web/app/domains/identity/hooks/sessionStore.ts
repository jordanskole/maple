import { ApiRequestError, ApiUnreachableError, type ApiClient, type IdentityProvider, type SignInChoice } from "@maple/identity";
import { SessionSchema, type Session } from "@maple/schema";
import { within } from "~/lib/within";

export type SessionState =
  | { status: "loading" }
  /** Sign-in itself didn't work: a missing setting, or the sign-in page couldn't be opened. */
  | { status: "failed"; message: string }
  | { status: "signed-out"; choices: SignInChoice[] }
  /** Someone is signed in, but the API didn't say what they may do. */
  | { status: "unavailable"; message: string }
  | { status: "signed-in"; session: Session; members: SignInChoice[] };

export type SessionBackend = {
  provider: IdentityProvider;
  /** A new API client, for one member's session. */
  openApi(session: { memberId: string; onUnauthenticated: () => void; onSessionChanged: () => void }): ApiClient;
  /** That session is over. */
  closeApi(): void;
};

/** How long a screen waits for `onMember`. Browser storage that is stuck must not keep anyone from signing in or out. */
const ON_MEMBER_LIMIT_MS = 5_000;

/**
 * Who is signed in and what they may do: the identity from the provider, then the permissions from `GET /v1/me`.
 * Kept out of React so the order of events can be tested.
 */
export function createSessionStore({
  connect,
  clearCache,
  onMember,
}: {
  connect: () => SessionBackend;
  clearCache: () => void;
  /**
   * Who this device is used by now, for what is kept on it between visits: a member once their session has loaded, or
   * null once the provider says nobody is signed in. Waited for, up to 5 seconds, so the last person's files are gone
   * before the next screen shows. Not called while loading or when something can't be reached.
   */
  onMember: (memberId: string | null) => void | Promise<void>;
}) {
  let state: SessionState = { status: "loading" };
  let backend: SessionBackend | undefined;
  // Every start, sign-in, switch, retry and sign-out takes the next number. Anything that comes back to an older one,
  // such as a 401 for the person before, is ignored.
  let latest = 0;
  let latestRefresh = 0;
  let api: ApiClient | undefined;
  /** Whose session this is, from the stored sign-in it began with. */
  let memberId: string | undefined;
  const listeners = new Set<() => void>();

  function set(next: SessionState) {
    state = next;
    for (const listener of listeners) listener();
  }

  const tell = (member: string | null) => within(ON_MEMBER_LIMIT_MS, (async () => onMember(member))(), undefined);

  /** The API's word on the signed-in person, over what the provider knows of them. */
  function signedIn(session: Session, members: SignInChoice[]): SessionState {
    const me = { memberId: session.memberId, displayName: session.displayName };
    return { status: "signed-in", session, members: members.map((choice) => (choice.memberId === me.memberId ? { ...choice, ...me } : choice)) };
  }

  async function begin(change?: (provider: IdentityProvider) => Promise<unknown>): Promise<void> {
    const turn = ++latest;
    const isStale = () => turn !== latest;
    const ifCurrent = (run: () => Promise<void>) => () => {
      if (!isStale()) void run();
    };
    try {
      backend ??= connect();
      const { provider, openApi, closeApi } = backend;
      await change?.(provider);
      const [identity, choices] = await Promise.all([provider.getIdentity(), provider.listSignInChoices()]);
      if (isStale()) return;
      memberId = identity?.memberId;
      closeApi();
      if (!identity) {
        // Takes the last person's screens down first.
        set({ status: "loading" });
        await tell(null);
        if (isStale()) return;
        clearCache();
        set({ status: "signed-out", choices });
        return;
      }

      // Takes the previous person's screens down before their cache is cleared.
      set({ status: "loading" });
      api = openApi({
        memberId: identity.memberId,
        // Only this member's sign-in: if another tab has replaced it, this starts again as whoever is there now.
        onUnauthenticated: ifCurrent(() => begin((p) => p.signOut({ memberId: identity.memberId }))),
        onSessionChanged: ifCurrent(() => begin()),
      });
      const session = await api.request("GET", "/v1/me", { schema: SessionSchema });
      if (isStale()) return;
      await tell(identity.memberId);
      if (isStale()) return;
      clearCache();
      set(signedIn(session, choices));
    } catch (error) {
      if (isStale()) return;
      backend?.closeApi();
      const fromApi = error instanceof ApiRequestError || error instanceof ApiUnreachableError;
      set({ status: fromApi ? "unavailable" : "failed", message: error instanceof Error ? error.message : String(error) });
    }
  }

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
      backend?.closeApi();
    },
    /** Start again if another tab has changed who is signed in. */
    async recheck() {
      if (!backend) return;
      const turn = latest;
      const stored = await backend.provider.getIdentity().catch(() => null);
      if (turn === latest && stored?.memberId !== memberId) await begin();
    },
    retry: () => begin(),
    /**
     * Read the same person's name and permissions again, without disturbing the page. The current session stays if that
     * fails, and an answer that comes back to a newer start or refresh is ignored. The client reports a 401 or a changed
     * session as it does for any request.
     */
    async refresh() {
      if (!api || state.status !== "signed-in") return;
      const turn = latest;
      const mine = ++latestRefresh;
      const session = await api.request("GET", "/v1/me", { schema: SessionSchema }).catch(() => null);
      if (!session || turn !== latest || mine !== latestRefresh) return;
      if (state.status !== "signed-in" || state.session.memberId !== session.memberId) return;
      set(signedIn(session, state.members));
    },
    /** Sign in, or switch, to a member; a provider with its own sign-in page ignores the id. */
    signIn: (memberId?: string) => begin((provider) => provider.signIn({ memberId })),
    signOut: () => begin((provider) => provider.signOut()),
  };
}
