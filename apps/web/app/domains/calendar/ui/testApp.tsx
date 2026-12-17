import { ChakraProvider, defaultSystem } from "@chakra-ui/react";
import { CalendarProvider } from "@maple/calendar";
import { createApiClient, type ApiClient, type IdentityProvider } from "@maple/identity";
import { STARTER_ROLES } from "@maple/schema";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createMemoryHistory, createRootRoute, createRoute, createRouter, Outlet, RouterProvider } from "@tanstack/react-router";
import { render } from "@testing-library/react";
import { SessionProvider } from "~/domains/identity";
import ToasterHost from "~/lib/ToasterHost";
import CalendarPage from "./CalendarPage";

export const HOUSEHOLD = "0190a000-0000-7000-8000-0000000000ff";
export const PARENT_A = "0190a000-0000-7000-8000-000000000001";
export const KID_A = "0190a000-0000-7000-8000-000000000002";
export const KID_B = "0190a000-0000-7000-8000-000000000003";

export const PARENT = [...STARTER_ROLES.parent];
export const KID = [...STARTER_ROLES.kid];

/** What crosses the fake wire: JSON. */
export type Json = string | number | boolean | null | Json[] | { [key: string]: Json };
export type TestRequest = { method: string; path: string; body: Json | undefined };
export type TestReply = { status: number; body: Json };
export const ok = (body: Json, status = 200): TestReply => ({ status, body });
export const refuse = (status: number, code: string, message: string, details?: Json): TestReply => ({
  status,
  body: { error: { code, message, ...(details === undefined ? {} : { details }) } },
});

/** For tests: the calendar page under the real session, API client and router, over a fake server. */
export function renderCalendar(answer: (request: TestRequest) => TestReply | Promise<TestReply>, permissions: string[] = PARENT) {
  const me = { memberId: PARENT_A, householdId: HOUSEHOLD, displayName: "Parent A" };
  const requests: TestRequest[] = [];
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
    openApi: ({ memberId: _memberId, ...events }: { memberId: string; onUnauthenticated: () => void; onSessionChanged: () => void }) =>
      (client = createApiClient({
        baseUrl: "",
        authHeaders: () => provider.authHeaders(me.memberId),
        ...events,
        fetch: async (url, init) => {
          const request = { method: init!.method!, path: String(url), body: init?.body ? JSON.parse(String(init.body)) : undefined };
          if (request.path === "/v1/me") return Response.json({ ...me, roleNames: [], permissions });
          requests.push(request);
          const { status, body } = await answer(request);
          return new Response(JSON.stringify(body), { status });
        },
      })),
    closeApi: () => {},
  });

  const root = createRootRoute({
    component: () => (
      <SessionProvider connect={connect}>
        <CalendarHost />
      </SessionProvider>
    ),
  });
  function CalendarHost() {
    return (
      <CalendarProvider client={client}>
        <Outlet />
      </CalendarProvider>
    );
  }
  const router = createRouter({
    routeTree: root.addChildren([createRoute({ getParentRoute: () => root, path: "/calendar", component: CalendarPage })]),
    history: createMemoryHistory({ initialEntries: ["/calendar"] }),
  });
  render(
    <ChakraProvider value={defaultSystem}>
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        {/* The app registers its own router's types; this one has only this page. */}
        <RouterProvider router={router as never} />
        <ToasterHost />
      </QueryClientProvider>
    </ChakraProvider>,
  );
  return { requests };
}
