// @vitest-environment jsdom
import { RouterProvider } from "@tanstack/react-router";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { getRouter } from "./router";

// The whole app, with the dev picker, opened on an address.
const APP = { id: "0190a000-0000-7000-8000-0000000000b1", name: "Hearth", scopes: ["read:calendar@household"] };
const asked: string[] = [];

beforeEach(() => {
  asked.length = 0;
  window.localStorage.clear();
  vi.stubGlobal("scrollTo", () => {});
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {}, addListener: () => {}, removeListener: () => {} }));
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    asked.push(url);
    if (url !== "/v1/me") return Response.json(APP);
    const memberId = new Headers(init?.headers).get("x-maple-dev-member");
    return Response.json({ memberId, householdId: "0190a000-0000-7000-8000-0000000000ff", displayName: "Parent A", roleNames: [], permissions: [] });
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

// Values the router would parse and write back differently.
it.each(["123", "1e3", "12345678901234567890", '{"a": 1}', "a+b/c=="])("signs in on /connect and keeps the address, with state %s, as the app sent it", async (state) => {
  const search = `?response_type=code&client_id=1.0&redirect_uri=http://localhost:8976/cb&state=${encodeURIComponent(state)}`;
  window.history.replaceState(null, "", `/connect${search}`);
  render(<RouterProvider router={getRouter()} />, { container: document });

  fireEvent.click(await screen.findByRole("button", { name: /Parent A/ }));
  expect((await screen.findByRole("heading", { name: /Hearth wants to use maple/ })).textContent).toContain("Parent A");
  expect(window.location.pathname + window.location.search).toBe(`/connect${search}`);
  expect(asked).toContain(`/v1/apps/request?clientId=1.0&redirectUri=${encodeURIComponent("http://localhost:8976/cb")}`);
  // Outside the app's shell.
  await waitFor(() => expect(screen.queryByRole("button", { name: "Toggle menu" })).toBeNull());
});
