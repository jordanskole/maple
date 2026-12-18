import { ChakraProvider, defaultSystem } from "@chakra-ui/react";
import { createApiClient, type ApiClient, type IdentityProvider } from "@maple/identity";
import { eventIdAt, unreadMessages, type ChatMessage, type Room, type RoomMember } from "@maple/schema";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createMemoryHistory, createRootRoute, createRoute, createRouter, Outlet, RouterProvider, useParams, useSearch } from "@tanstack/react-router";
import { act, render } from "@testing-library/react";
import { vi } from "vitest";
import { SessionProvider } from "~/domains/identity";
import ChatProvider from "../hooks/ChatProvider";
import type { ChatState, ChatStore, RoomView } from "../store/chatStore";
import ChatPage from "./ChatPage";
import RoomPage from "./RoomPage";

export const HOUSEHOLD = "0190a000-0000-7000-8000-0000000000ff";
export const PARENT_A = "0190a000-0000-7000-8000-000000000001";
export const PARENT_B = "0190a000-0000-7000-8000-000000000002";
export const MAPLE = "0190a000-0000-7000-8000-000000000003";
export const FAMILY = "0190a000-0000-7000-8000-00000000000a";

/** Today at 8:00 UTC, plus some minutes. */
export const at = (minutes: number) => new Date(Date.UTC(2026, 11, 12, 8) + minutes * 60_000);

export const member = (principalId: string, displayName: string, changes: Partial<RoomMember> = {}): RoomMember => ({
  principalId,
  displayName,
  kind: "member",
  handle: null,
  removed: false,
  joinedAt: at(-1000).toISOString(),
  lastReadAt: null,
  ...changes,
});
export const maple = () => member(MAPLE, "Maple", { kind: "agent", handle: "maple" });

export const says = (minutes: number, authorId: string, body: string, changes: Partial<ChatMessage> = {}): ChatMessage => ({
  id: eventIdAt(at(minutes)),
  roomId: FAMILY,
  authorId,
  parentId: null,
  clientId: crypto.randomUUID(),
  body,
  sentAt: at(minutes).toISOString(),
  card: null,
  reactions: [],
  ...changes,
});

/** Family, read by Parent A up to `readTo`. */
export function family(messages: ChatMessage[], changes: Partial<Room & Pick<RoomView, "from" | "atStart">> = {}, readTo = 0): RoomView {
  const members = changes.members ?? [
    member(PARENT_A, "Parent A", { lastReadAt: at(readTo).toISOString() }),
    member(PARENT_B, "Parent B"),
    maple(),
  ];
  return {
    id: FAMILY,
    name: "Family",
    visibility: "public",
    createdAt: at(-2000).toISOString(),
    from: at(-100).toISOString(),
    atStart: true,
    ...changes,
    members,
    messages: [...messages].sort((a, b) => (a.id < b.id ? -1 : 1)),
    unread: unreadMessages(messages, members.find((each) => each.principalId === PARENT_A)).length,
  };
}

/** A chat store whose state the test sets. */
export function fakeStore(initial: Partial<ChatState> = {}) {
  let state: ChatState = { status: "ready", offline: false, caughtUp: true, rooms: [], sending: [], ...initial };
  const listeners = new Set<() => void>();
  const store = {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    start: vi.fn<ChatStore["start"]>(async () => {}),
    stop: vi.fn<ChatStore["stop"]>(),
    setWatching: vi.fn<ChatStore["setWatching"]>(),
    post: vi.fn<ChatStore["post"]>(async () => null),
    retry: vi.fn<ChatStore["retry"]>(async () => null),
    discard: vi.fn<ChatStore["discard"]>(),
    react: vi.fn<ChatStore["react"]>(async () => {}),
    loadOlder: vi.fn<ChatStore["loadOlder"]>(async () => {}),
    markRead: vi.fn<ChatStore["markRead"]>(async () => {}),
    join: vi.fn<ChatStore["join"]>(async () => {}),
  } satisfies ChatStore;
  const set = (change: Partial<ChatState>) =>
    act(() => {
      state = { ...state, ...change };
      for (const listener of listeners) listener();
    });
  return Object.assign(store, { set });
}

/** For tests: the chat pages under the real session and router, over a fake store. Screens are wide unless told otherwise. */
export function renderChat(
  path: string,
  store: ReturnType<typeof fakeStore>,
  { permissions = ["create:message@self"], width = 1400 }: { permissions?: string[]; width?: number } = {},
) {
  vi.stubGlobal("scrollTo", () => {});
  // jsdom has none, and a menu asks for it, a moment after it opens, on the item it starts on.
  Element.prototype.scrollIntoView = () => {};
  vi.stubGlobal("matchMedia", (query: string) => ({
    media: query,
    matches: width >= Number(/min-width: ([\d.]+)rem/.exec(query)?.[1] ?? 0) * 16,
    addEventListener() {},
    removeEventListener() {},
  }));
  const me = { memberId: PARENT_A, householdId: HOUSEHOLD, displayName: "Parent A" };
  const provider: IdentityProvider = {
    getIdentity: async () => me,
    signIn: async () => me,
    signOut: async () => {},
    listSignInChoices: async () => [],
    authHeaders: async () => ({}),
  };
  let client: ApiClient;
  const connect = () => ({
    provider,
    openApi: () =>
      (client = createApiClient({
        baseUrl: "",
        authHeaders: async () => ({}),
        fetch: async () => Response.json({ ...me, roleNames: [], permissions }),
      })),
    closeApi: () => {},
  });
  function Host() {
    return (
      <ChatProvider client={client} open={() => store}>
        <Outlet />
      </ChatProvider>
    );
  }
  const root = createRootRoute({
    component: () => (
      <SessionProvider connect={connect}>
        <Host />
      </SessionProvider>
    ),
  });
  const chat = createRoute({
    getParentRoute: () => root,
    path: "/chat",
    component: () => (
      <ChatPage>
        <Outlet />
      </ChatPage>
    ),
  });
  const room = createRoute({
    getParentRoute: () => chat,
    path: "/$roomId",
    validateSearch: (search: { thread?: string }) => ({ thread: search.thread }),
    component: OneRoom,
  });
  function OneRoom() {
    const { roomId } = useParams({ strict: false }) as { roomId: string };
    const { thread } = useSearch({ strict: false }) as { thread?: string };
    return <RoomPage roomId={roomId} thread={thread} />;
  }
  const router = createRouter({
    routeTree: root.addChildren([chat.addChildren([room])]),
    history: createMemoryHistory({ initialEntries: [path] }),
  });
  const view = render(
    <ChakraProvider value={defaultSystem}>
      <QueryClientProvider client={new QueryClient()}>
        {/* The app registers its own router's types; this one has only chat's pages. */}
        <RouterProvider router={router as never} />
      </QueryClientProvider>
    </ChakraProvider>,
  );
  return {
    ...view,
    location: () => router.state.location.href,
    back: () => act(async () => router.history.back()),
    /** How many entries of the history are before this one. */
    entries: () => router.state.location.state.__TSR_index,
  };
}
