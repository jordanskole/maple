// @vitest-environment jsdom
import { ChakraProvider, defaultSystem } from "@chakra-ui/react";
import { createMemoryHistory, createRootRoute, createRouter, RouterProvider } from "@tanstack/react-router";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const held = vi.hoisted(() => ({ permissions: [] as string[], mailboxes: [] as { status: string }[] }));
vi.mock("~/domains/connections", () => ({ useMailboxes: () => ({ mailboxes: held.mailboxes }) }));
vi.mock("~/domains/chat", () => ({ useUnread: () => 0 }));
vi.mock("~/domains/identity", () => ({ useSession: () => ({ can: (permission: string) => held.permissions.includes(permission) }) }));

const { default: Sidebar } = await import("./Sidebar");

afterEach(cleanup);

async function renderSidebar(permissions: string[], mailboxes: { status: string }[] = []) {
  held.permissions = permissions;
  held.mailboxes = mailboxes;
  const router = createRouter({
    routeTree: createRootRoute({ component: () => <Sidebar onNavigate={() => {}} /> }),
    history: createMemoryHistory({ initialEntries: ["/"] }),
  });
  render(
    <ChakraProvider value={defaultSystem}>
      <RouterProvider router={router as never} />
    </ChakraProvider>,
  );
  await screen.findByRole("link", { name: "Chat" });
}

describe("Sidebar", () => {
  it("Calendar appears only with read:calendar@household", async () => {
    await renderSidebar(["read:calendar@household"]);
    expect(screen.getByRole("link", { name: "Calendar" }).getAttribute("href")).toBe("/calendar");
    cleanup();
    await renderSidebar(["create:message@self"]);
    expect(screen.queryByRole("link", { name: "Calendar" })).toBeNull();
  });

  it("Apps appears to everyone", async () => {
    await renderSidebar([]);
    expect(screen.getByRole("link", { name: "Apps" }).getAttribute("href")).toBe("/apps");
  });

  it("Connections appears with read:mail@self", async () => {
    await renderSidebar(["read:mail@self"]);
    expect(screen.getByRole("link", { name: "Connections" }).getAttribute("href")).toBe("/connections");
  });

  it("Connections doesn't appear for a kid with no mailbox", async () => {
    await renderSidebar(["create:message@self"], [{ status: "disconnected" }]);
    expect(screen.queryByRole("link", { name: "Connections" })).toBeNull();
  });

  it("Connections appears for someone who still has a mailbox", async () => {
    await renderSidebar([], [{ status: "needsReconnect" }]);
    expect(screen.getByRole("link", { name: "Connections" })).toBeTruthy();
  });
});
