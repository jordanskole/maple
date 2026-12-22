// @vitest-environment jsdom
import { ChakraProvider, defaultSystem } from "@chakra-ui/react";
import { ApiRequestError } from "@maple/identity";
import type { Mailbox } from "@maple/schema";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const server = vi.hoisted(() => ({
  calls: [] as { method: string; path: string; body?: object }[],
  handle: (_call: { method: string; path: string; body?: object }): object | Error => ({}),
}));
const held = vi.hoisted(() => ({ permissions: ["read:mail@self"] }));
vi.mock("~/domains/identity", () => ({ useSession: () => ({ can: (permission: string) => held.permissions.includes(permission) }) }));
vi.mock("~/lib/api", () => ({
  getApiClient: () => ({
    request: async (method: string, path: string, { schema, body }: { schema: { parse(data: object): object }; body?: object }) => {
      server.calls.push({ method, path, body });
      const reply = server.handle({ method, path, body });
      if (reply instanceof Error) throw reply;
      return schema.parse(reply);
    },
  }),
}));

const { default: ConnectionsPage } = await import("./ConnectionsPage");
const { default: GmailReturnPage } = await import("./GmailReturnPage");

const box = (changes: Partial<Mailbox>): Mailbox => ({
  id: "0190a000-0000-7000-8000-0000000000a1",
  provider: "gmail",
  address: "school@example.com",
  connectedAt: "2026-12-18T12:00:00.000Z",
  status: "connected",
  ...changes,
});
const list = (gmailAvailable: boolean, mailboxes: Mailbox[]) => ({ gmailAvailable, mailboxes });
const assign = vi.fn<(url: string) => void>();

beforeEach(() => {
  server.calls = [];
  held.permissions = ["read:mail@self"];
  vi.stubGlobal("location", { origin: "http://localhost:3000", pathname: "/connections/gmail", assign });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  assign.mockReset();
});

function renderIn(ui: React.ReactNode, { strict = false } = {}) {
  const tree = (
    <ChakraProvider value={defaultSystem}>
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>
    </ChakraProvider>
  );
  return render(strict ? <StrictMode>{tree}</StrictMode> : tree);
}

describe("ConnectionsPage", () => {
  it("says Gmail isn't set up and has no button when gmailAvailable is false", async () => {
    server.handle = () => list(false, []);
    renderIn(<ConnectionsPage />);
    await screen.findByText("Gmail isn't set up for this household yet.");
    expect(screen.queryByRole("button", { name: "Connect Gmail" })).toBeNull();
  });

  it("hides disconnected mailboxes and offers Reconnect for one that needs it", async () => {
    server.handle = () =>
      list(true, [
        box({ id: "0190a000-0000-7000-8000-0000000000a1", address: "school@example.com" }),
        box({ id: "0190a000-0000-7000-8000-0000000000a2", address: "gone@example.com", status: "disconnected" }),
        box({ id: "0190a000-0000-7000-8000-0000000000a3", address: "old@example.com", status: "needsReconnect" }),
      ]);
    renderIn(<ConnectionsPage />);
    await screen.findByText("school@example.com");
    expect(screen.queryByText("gone@example.com")).toBeNull();
    expect(screen.getByText("Needs reconnecting")).toBeTruthy();
    expect(screen.getAllByRole("button", { name: /^Reconnect/ })).toHaveLength(1);
    expect(screen.getByRole("button", { name: "Reconnect old@example.com" })).toBeTruthy();
  });

  it("offers no Connect or Reconnect without read:mail@self, but still Disconnect", async () => {
    held.permissions = [];
    server.handle = () => list(true, [box({ address: "old@example.com", status: "needsReconnect" })]);
    renderIn(<ConnectionsPage />);
    expect(await screen.findByRole("button", { name: "Disconnect old@example.com" })).toBeTruthy();
    expect(screen.getByText("Needs reconnecting")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Connect Gmail" })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Reconnect/ })).toBeNull();
    // Not set up isn't theirs to know: the API says unavailable to anyone who can't connect.
    expect(screen.queryByText("Gmail isn't set up for this household yet.")).toBeNull();
  });

  it("Connect Gmail posts the origin and goes to the address it gets", async () => {
    server.handle = ({ path }) => (path.endsWith("/start") ? { url: "https://accounts.google.com/o/oauth2/v2/auth" } : list(true, []));
    renderIn(<ConnectionsPage />);
    fireEvent.click(await screen.findByRole("button", { name: "Connect Gmail" }));
    await waitFor(() => expect(assign).toHaveBeenCalledWith("https://accounts.google.com/o/oauth2/v2/auth"));
    expect(server.calls).toContainEqual({ method: "POST", path: "/v1/mailboxes/gmail/start", body: { origin: "http://localhost:3000" } });
  });

  it("doesn't go to an address that isn't Google's sign-in, and shows an error", async () => {
    for (const url of ["https://evil.example/auth", "http://accounts.google.com/auth", "https://accounts.google.com.evil.example/auth"]) {
      server.handle = ({ path }) => (path.endsWith("/start") ? { url } : list(true, []));
      renderIn(<ConnectionsPage />);
      fireEvent.click(await screen.findByRole("button", { name: "Connect Gmail" }));
      expect((await screen.findByRole("alert")).textContent).toContain("Gmail couldn't be connected. Try again.");
      expect(assign).not.toHaveBeenCalled();
      cleanup();
    }
  });

  it("asks before disconnecting, and keeps the mailbox with Retry when it fails", async () => {
    let failing = true;
    server.handle = ({ method }) => {
      if (method === "GET") return list(true, [box({})]);
      if (failing) return new ApiRequestError({ status: 500, code: "INTERNAL_ERROR", message: "Something went wrong." });
      return { mailbox: box({ status: "disconnected" }) };
    };
    renderIn(<ConnectionsPage />);
    fireEvent.click(await screen.findByRole("button", { name: "Disconnect school@example.com" }));
    expect(screen.getByText("Automations that use this mailbox will fail until you connect it again.")).toBeTruthy();
    expect(server.calls.some((call) => call.method === "DELETE")).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Disconnect" }));
    expect((await screen.findByRole("alert")).textContent).toContain("Something went wrong.");
    expect(screen.getAllByText("school@example.com").length).toBeGreaterThan(0);
    failing = false;
    server.handle = ({ method }) => (method === "GET" ? list(true, [box({ status: "disconnected" })]) : { mailbox: box({ status: "disconnected" }) });
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    await waitFor(() => expect(screen.queryByText("school@example.com")).toBeNull());
  });
});

describe("GmailReturnPage", () => {
  it("the return page clears the address bar before it posts the code, once, even in StrictMode", async () => {
    const order: string[] = [];
    const replaceState = vi.spyOn(window.history, "replaceState").mockImplementation(() => void order.push("clear"));
    server.handle = ({ method, path }) => {
      order.push(`${method} ${path}`);
      return { mailbox: box({}) };
    };
    const onDone = vi.fn();
    renderIn(<GmailReturnPage search="?code=abc&state=xyz&scope=gmail" onDone={onDone} />, { strict: true });
    await waitFor(() => expect(onDone).toHaveBeenCalledWith(false));
    expect(order.slice(0, 2)).toEqual(["clear", "POST /v1/mailboxes/gmail/finish"]);
    expect(server.calls.filter((call) => call.path.endsWith("/finish"))).toEqual([
      { method: "POST", path: "/v1/mailboxes/gmail/finish", body: { code: "abc", state: "xyz" } },
    ]);
    expect(replaceState).toHaveBeenCalledWith(window.history.state, "", "/connections/gmail");
    replaceState.mockRestore();
  });

  it("a cancelled connection shows a message and posts nothing", async () => {
    const onDone = vi.fn();
    renderIn(<GmailReturnPage search="?error=access_denied&state=xyz" onDone={onDone} />);
    await waitFor(() => expect(onDone).toHaveBeenCalledWith(true));
    expect(server.calls).toEqual([]);
    cleanup();
    server.handle = () => list(true, []);
    renderIn(<ConnectionsPage failedNotice />);
    expect((await screen.findByRole("status")).textContent).toContain("Gmail wasn't connected.");
  });

  it("goes back with the failure when the API refuses", async () => {
    server.handle = () => new ApiRequestError({ status: 400, code: "VALIDATION_ERROR", message: "No." });
    const onDone = vi.fn();
    renderIn(<GmailReturnPage search="?code=abc&state=xyz" onDone={onDone} />);
    await waitFor(() => expect(onDone).toHaveBeenCalledWith(true));
  });
});
