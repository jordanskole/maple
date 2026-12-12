// @vitest-environment jsdom
import { ChakraProvider, defaultSystem } from "@chakra-ui/react";
import { createApiClient, type IdentityProvider } from "@maple/identity";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import SessionProvider from "./SessionProvider";
import type { SessionBackend } from "./sessionStore";

afterEach(cleanup);

const ME = {
  memberId: "0190a000-0000-7000-8000-000000000001",
  householdId: "0190a000-0000-7000-8000-0000000000ff",
  displayName: "Parent A",
};

function setup() {
  let signedIn = true;
  const api = { up: false };
  const provider = {
    getIdentity: async () => (signedIn ? ME : null),
    signIn: async () => ME,
    signOut: vi.fn(async () => void (signedIn = false)),
    listSignInChoices: async () => [],
    authHeaders: async () => ({}),
  } satisfies IdentityProvider;
  const backend: SessionBackend = {
    provider,
    openApi: ({ memberId: _memberId, ...events }) =>
      createApiClient({
        baseUrl: "",
        authHeaders: provider.authHeaders,
        ...events,
        fetch: async () => {
          if (!api.up) throw new TypeError("Failed to fetch");
          return new Response(JSON.stringify({ ...ME, roleNames: [], permissions: [] }));
        },
      }),
    closeApi: () => {},
  };
  const open = (connect: () => SessionBackend) =>
    render(
      <ChakraProvider value={defaultSystem}>
        <QueryClientProvider client={new QueryClient()}>
          <SessionProvider connect={connect}>The app</SessionProvider>
        </QueryClientProvider>
      </ChakraProvider>,
    );
  return { api, provider, backend, open };
}

it("Retry on the API-unavailable screen opens the app once the API is back", async () => {
  const { api, backend, open } = setup();
  open(() => backend);
  const retry = await screen.findByRole("button", { name: "Retry" });
  expect(screen.getByRole("alert").textContent).toBe("Maple can't reach its server.");
  api.up = true;
  fireEvent.click(retry);
  expect(await screen.findByText("The app")).toBeTruthy();
});

it("Sign out on the API-unavailable screen signs out", async () => {
  const { provider, backend, open } = setup();
  open(() => backend);
  fireEvent.click(await screen.findByRole("button", { name: "Sign out" }));
  expect(await screen.findByRole("button", { name: "Sign in" })).toBeTruthy();
  expect(provider.signOut).toHaveBeenCalledTimes(1);
});

it("Retry on the failed sign-in screen tries again", async () => {
  const { api, backend, open } = setup();
  api.up = true;
  const connect = vi.fn(() => backend).mockImplementationOnce(() => {
    throw new Error("a setting is missing");
  });
  open(connect);
  fireEvent.click(await screen.findByRole("button", { name: "Retry" }));
  expect(await screen.findByText("The app")).toBeTruthy();
});
