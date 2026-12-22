// @vitest-environment jsdom
import { ChakraProvider, defaultSystem } from "@chakra-ui/react";
import { createMemoryHistory, createRootRoute, createRoute, createRouter, Outlet, RouterProvider } from "@tanstack/react-router";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import Layout from "./Layout";

vi.mock("~/domains/identity", () => ({ useSession: () => ({ can: () => true }), SignedInAs: () => null }));
const unread = vi.hoisted(() => ({ count: 0 }));
vi.mock("~/domains/chat", () => ({ useUnread: () => unread.count }));
vi.mock("~/domains/connections", () => ({ useMailboxes: () => ({ mailboxes: [] }) }));
vi.mock("~/lib/colorMode", () => ({ ColorModeButton: () => null }));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function open(screenWidth: "phone" | "desktop") {
  vi.stubGlobal("matchMedia", () => ({ matches: screenWidth === "desktop" }));
  vi.stubGlobal("scrollTo", () => {});
  const root = createRootRoute({ component: () => <Layout><Outlet /></Layout> });
  const page = (path: string) => createRoute({ getParentRoute: () => root, path, component: () => <p>Page {path}</p> });
  const router = createRouter({
    routeTree: root.addChildren([page("/chat"), page("/team"), page("/automations")]),
    history: createMemoryHistory({ initialEntries: ["/chat"] }),
  });
  render(
    <ChakraProvider value={defaultSystem}>
      <RouterProvider router={router as never} />
    </ChakraProvider>,
  );
  return screen.findByText("Page /chat");
}

it("on a phone, starts with the sidebar closed, and closes it when a link is chosen", async () => {
  await open("phone");
  expect(screen.queryByRole("link")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Toggle menu" }));
  fireEvent.click(await screen.findByRole("link", { name: "Team" }));
  await screen.findByText("Page /team");
  await waitFor(() => expect(screen.queryByRole("link")).toBeNull());
});

it("on a wider screen, keeps the sidebar open when a link is chosen", async () => {
  await open("desktop");
  fireEvent.click(screen.getByRole("link", { name: "Team" }));
  await screen.findByText("Page /team");
  expect(screen.getByRole("link", { name: "Chat" })).toBeTruthy();
});

it("counts the unread messages beside Chat", async () => {
  unread.count = 3;
  await open("desktop");
  expect(screen.getByRole("link", { name: "Chat 3 unread" })).toBeTruthy();
  unread.count = 0;
});
