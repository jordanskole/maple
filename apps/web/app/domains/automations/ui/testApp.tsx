import { ChakraProvider, defaultSystem } from "@chakra-ui/react";
import { AutomationsProvider } from "@maple/automations";
import { createApiClient, type ApiClient, type IdentityProvider } from "@maple/identity";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createMemoryHistory, createRootRoute, createRoute, createRouter, Outlet, RouterProvider, useParams } from "@tanstack/react-router";
import { render } from "@testing-library/react";
import { SessionProvider } from "~/domains/identity";
import ToasterHost from "~/lib/ToasterHost";
import AutomationBuilder from "./AutomationBuilder";
import AutomationPage from "./AutomationPage";
import AutomationsPage from "./AutomationsPage";

const ME = {
  memberId: "0190a000-0000-7000-8000-000000000001",
  householdId: "0190a000-0000-7000-8000-0000000000ff",
  displayName: "Parent A",
};

export type TestRequest = { method: string; path: string; body: unknown };
export type TestReply = { status: number; body: unknown };
export const ok = (body: unknown, status = 200): TestReply => ({ status, body });
export const refuse = (status: number, code: string, message: string): TestReply => ({ status, body: { error: { code, message } } });

/** For tests: the automations pages under the real session, API client and router, over a fake server. */
export function renderApp(
  path: string,
  answer: (request: TestRequest) => TestReply | Promise<TestReply>,
  permissions = ["read:automation@household", "create:automation@household"],
) {
  const requests: TestRequest[] = [];
  const provider: IdentityProvider = {
    getIdentity: async () => ME,
    signIn: async () => ME,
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
        authHeaders: () => provider.authHeaders(ME.memberId),
        ...events,
        fetch: async (url, init) => {
          const request = { method: init!.method!, path: String(url), body: init?.body ? JSON.parse(String(init.body)) : undefined };
          if (request.path === "/v1/me") return Response.json({ ...ME, roleNames: [], permissions });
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
        <AutomationsHost />
      </SessionProvider>
    ),
  });
  function AutomationsHost() {
    return (
      <AutomationsProvider client={client}>
        <Outlet />
      </AutomationsProvider>
    );
  }
  const one = createRoute({ getParentRoute: () => root, path: "/automations/$id", component: OneAutomation });
  function OneAutomation() {
    const { id } = useParams({ strict: false }) as { id: string };
    return <AutomationPage id={id} />;
  }
  const router = createRouter({
    routeTree: root.addChildren([
      createRoute({ getParentRoute: () => root, path: "/automations", component: AutomationsPage }),
      createRoute({ getParentRoute: () => root, path: "/automations/new", component: AutomationBuilder }),
      one,
    ]),
    history: createMemoryHistory({ initialEntries: [path] }),
  });
  render(
    <ChakraProvider value={defaultSystem}>
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        {/* The app registers its own router's types; this one has only these pages. */}
        <RouterProvider router={router as never} />
        <ToasterHost />
      </QueryClientProvider>
    </ChakraProvider>,
  );
  return { requests, location: () => router.state.location.pathname };
}
