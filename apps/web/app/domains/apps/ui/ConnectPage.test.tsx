// @vitest-environment jsdom
import { ChakraProvider, defaultSystem } from "@chakra-ui/react";
import { ConnectedAppsProvider } from "@maple/connected-apps";
import { createApiClient, type ApiClient, type IdentityProvider } from "@maple/identity";
import { PERMISSION_DESCRIPTIONS, type AppRequestResponse } from "@maple/schema";
import { focusManager, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { SessionProvider } from "~/domains/identity";
import { authorizeUrl, readConnectRequest } from "../hooks/connectRequest";
import ConnectPage from "./ConnectPage";

const ME = {
  memberId: "0190a000-0000-7000-8000-000000000001",
  householdId: "0190a000-0000-7000-8000-0000000000ff",
  displayName: "Parent A",
};
const APP_ID = "0190a000-0000-7000-8000-0000000000b1";
const APP: AppRequestResponse = { id: APP_ID, name: "Hearth", scopes: ["read:calendar@household", "update:calendar@household"] };
const GRANT = { ...APP, allowedAt: "2026-12-19T12:00:00.000Z", lastUsedAt: null };
const LOGIN = "https://login.example";
const REDIRECT = "http://localhost:8976/cb?x=1";
const searchOf = (changes: Record<string, string> = {}) =>
  `?${new URLSearchParams({ response_type: "code", client_id: "client-1", redirect_uri: REDIRECT, state: "123", ...changes })}`;
const CANCELLED = `${REDIRECT}&error=access_denied&state=123`;

type Reply = { status: number; body: object };
const ok = (body: object): Reply => ({ status: 200, body });
const refuse = (status: number, code: string, message: string): Reply => ({ status, body: { error: { code, message } } });
const NO_APP = refuse(404, "NOT_FOUND", "There is no such app.");

/** A reply that arrives when the test says so. */
function later() {
  let resolve!: (reply: Reply) => void;
  const promise = new Promise<Reply>((done) => (resolve = done));
  return { promise, resolve };
}

const replace = vi.fn<(url: string) => void>();
const assign = vi.fn<(url: string) => void>();
beforeEach(() => void vi.stubGlobal("location", { replace, assign, href: "http://localhost:3000/connect" }));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  replace.mockReset();
  assign.mockReset();
  focusManager.setFocused(undefined);
});

/** The page under the real session, hooks and API client, over a fake server. */
function setup({ search = searchOf(), cognitoDomain = LOGIN as string | null } = {}) {
  const server = {
    calls: [] as string[],
    request: (): Reply | Promise<Reply> => ok(APP),
    grant: (): Reply | Promise<Reply> => ok(GRANT),
  };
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
        authHeaders: async () => ({}),
        ...events,
        fetch: async (url, init) => {
          if (String(url) === "/v1/me") return Response.json({ ...ME, roleNames: [], permissions: [] });
          const call = `${init!.method} ${String(url)}`;
          server.calls.push(call);
          const reply = await (call.startsWith("PUT") ? server.grant() : server.request());
          return Response.json(reply.body, { status: reply.status });
        },
      })),
    closeApi: () => {},
  });
  function Page() {
    return (
      <ConnectedAppsProvider client={client}>
        <ConnectPage search={search} cognitoDomain={cognitoDomain} />
      </ConnectedAppsProvider>
    );
  }
  render(
    <ChakraProvider value={defaultSystem}>
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <SessionProvider connect={connect}>
          <Page />
        </SessionProvider>
      </QueryClientProvider>
    </ChakraProvider>,
  );
  return server;
}

const button = (name: string) => screen.queryByRole<HTMLButtonElement>("button", { name });
const allowButton = () => screen.findByRole<HTMLButtonElement>("button", { name: "Allow" });
const GRANT_CALL = `PUT /v1/apps/${APP_ID}/grant`;
const wait = () => act(() => new Promise((resolve) => setTimeout(resolve, 30)));
/** Looking away and back, which asks the API again. */
const lookAgain = () =>
  act(async () => {
    focusManager.setFocused(false);
    focusManager.setFocused(true);
  });

function expectNoWayToTheApp() {
  expect(button("Allow")).toBeNull();
  expect(button("Cancel")).toBeNull();
  expect(screen.queryByRole("link")).toBeNull();
  expect(document.body.textContent).not.toContain("localhost:8976");
  expect(replace).not.toHaveBeenCalled();
  expect(assign).not.toHaveBeenCalled();
}

it("says who the app would act as, what it could do and where it goes", async () => {
  const server = setup();
  await allowButton();
  expect(screen.getByRole("heading").textContent).toBe("Hearth wants to use maple as you, Parent A");
  expect(screen.getAllByRole("listitem").map((item) => item.textContent)).toEqual([
    PERMISSION_DESCRIPTIONS["read:calendar@household"],
    PERMISSION_DESCRIPTIONS["update:calendar@household"],
  ]);
  expect(screen.getByText("localhost:8976")).toBeTruthy();
  expect(server.calls).toEqual([`GET /v1/apps/request?clientId=client-1&redirectUri=${encodeURIComponent(REDIRECT)}`]);
});

it("shows names and scopes as text, and a scope it doesn't know as it is", async () => {
  const server = setup();
  server.request = () => ok({ ...APP, name: "<b>Hearth</b>", scopes: ["read:<i>x</i>@household", "constructor"] });
  await allowButton();
  expect(screen.getByRole("heading").textContent).toContain("<b>Hearth</b>");
  expect(screen.getAllByRole("listitem").map((item) => item.textContent)).toEqual(["read:<i>x</i>@household", "constructor"]);
});

it("Allow saves the grant, and only then goes to Cognito", async () => {
  const server = setup();
  const saved = later();
  server.grant = () => saved.promise;
  fireEvent.click(await allowButton());
  await waitFor(() => expect(server.calls).toContain(GRANT_CALL));
  await wait();
  expect(replace).not.toHaveBeenCalled();
  expect(button("Cancel")!.disabled).toBe(true);
  saved.resolve(ok(GRANT));
  await waitFor(() => expect(replace).toHaveBeenCalledWith(authorizeUrl(LOGIN, readConnectRequest(searchOf())!)));
  expect(replace).toHaveBeenCalledTimes(1);
  expect(assign).not.toHaveBeenCalled();
});

it("pressing Allow twice, or Cancel after it, sends one request", async () => {
  const server = setup();
  const allow = await allowButton();
  act(() => {
    allow.click();
    allow.click();
    button("Cancel")!.click();
  });
  await waitFor(() => expect(replace).toHaveBeenCalled());
  fireEvent.click(allow);
  await wait();
  expect(server.calls.filter((call) => call === GRANT_CALL)).toHaveLength(1);
  expect(replace).toHaveBeenCalledTimes(1);
});

it("stays and shows the error when Allow fails, and can be pressed again", async () => {
  const server = setup();
  server.grant = () => refuse(500, "INTERNAL_ERROR", "Something went wrong.");
  fireEvent.click(await allowButton());
  expect((await screen.findByRole("alert")).textContent).toContain("Something went wrong.");
  expect(replace).not.toHaveBeenCalled();
  server.grant = () => ok(GRANT);
  fireEvent.click(await allowButton());
  await waitFor(() => expect(replace).toHaveBeenCalledTimes(1));
});

it("offers no way to an app that was removed before Allow was pressed", async () => {
  const server = setup();
  const allow = await allowButton();
  server.grant = server.request = () => NO_APP;
  fireEvent.click(allow);
  await waitFor(() => expect(button("Cancel")).toBeNull());
  expect(screen.getByRole("alert").textContent).toContain("There is no such app.");
  expectNoWayToTheApp();
});

it("Cancel goes back to the app and calls nothing", async () => {
  const server = setup();
  await allowButton();
  const before = server.calls.length;
  fireEvent.click(button("Cancel")!);
  expect(replace.mock.calls).toEqual([[CANCELLED]]);
  await wait();
  expect(server.calls).toHaveLength(before);
});

it.each([
  ["an unknown app", NO_APP],
  ["an address it isn't registered with", refuse(400, "VALIDATION_ERROR", "This app didn't give an address it's registered with.")],
])("shows the API's message for %s, with no way to the app", async (_name, reply) => {
  // An unsupported response type too: that answer also goes to the app.
  for (const response_type of ["code", "token"]) {
    const server = setup({ search: searchOf({ response_type }) });
    server.request = () => reply;
    const { message } = (reply.body as { error: { message: string } }).error;
    expect((await screen.findByRole("alert")).textContent).toContain(message);
    expect(button("Retry")).toBeNull();
    await wait();
    expectNoWayToTheApp();
    cleanup();
  }
});

it("offers Retry, and nothing else, when the API can't answer", async () => {
  const server = setup();
  server.request = () => refuse(500, "INTERNAL_ERROR", "Something went wrong.");
  const retry = await screen.findByRole("button", { name: "Retry" });
  expectNoWayToTheApp();
  server.request = () => ok(APP);
  fireEvent.click(retry);
  expect(await allowButton()).toBeTruthy();
});

it("can't be allowed while it asks again, and shows only the error if the app has gone", async () => {
  const server = setup();
  await allowButton();
  const again = later();
  server.request = () => again.promise;
  await lookAgain();
  await waitFor(() => expect(button("Allow")!.disabled).toBe(true));
  fireEvent.click(button("Allow")!);
  again.resolve(NO_APP);
  expect((await screen.findByRole("alert")).textContent).toContain("There is no such app.");
  expectNoWayToTheApp();
  expect(screen.queryByRole("heading", { name: /Hearth/ })).toBeNull();
  expect(server.calls).not.toContain(GRANT_CALL);
});

it("sends an unsupported response type back, only once the API has accepted the address", async () => {
  const server = setup({ search: searchOf({ response_type: "token" }) });
  const accepted = later();
  server.request = () => accepted.promise;
  await waitFor(() => expect(server.calls).toHaveLength(1));
  await wait();
  expectNoWayToTheApp();
  accepted.resolve(ok(APP));
  await waitFor(() => expect(replace.mock.calls).toEqual([[`${REDIRECT}&error=unsupported_response_type&state=123`]]));
  expect(button("Allow")).toBeNull();
});

it("says so, with no Allow button, when the person holds none of the permissions", async () => {
  const server = setup();
  server.request = () => ok({ ...APP, scopes: [] });
  expect(await screen.findByText(/You don't have any of the permissions this app asks for/)).toBeTruthy();
  expect(button("Allow")).toBeNull();
  fireEvent.click(button("Cancel")!);
  expect(replace.mock.calls).toEqual([[CANCELLED]]);
});

it("asks the API nothing when the link is missing the app or its address", async () => {
  const server = setup({ search: "?client_id=client-1&state=123" });
  expect((await screen.findByRole("alert")).textContent).toContain("This link is incomplete");
  expectNoWayToTheApp();
  expect(server.calls).toEqual([]);
});

it("with the dev provider, saves the grant and says there is no sign-in server here", async () => {
  const server = setup({ cognitoDomain: null });
  fireEvent.click(await allowButton());
  expect(await screen.findByText(/There is no sign-in server here/)).toBeTruthy();
  expect(server.calls).toContain(GRANT_CALL);
  expect(replace).not.toHaveBeenCalled();
  expect(button("Allow")).toBeNull();
  expect(button("Cancel")).toBeNull();
});
