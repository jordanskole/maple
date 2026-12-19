// @vitest-environment jsdom
import { ChakraProvider, defaultSystem } from "@chakra-ui/react";
import { ConnectedAppsProvider } from "@maple/connected-apps";
import { createApiClient, type ApiClient, type IdentityProvider } from "@maple/identity";
import { PERMISSION_DESCRIPTIONS, STARTER_ROLES, type ConnectedApp, type RegisteredApp } from "@maple/schema";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { inspect } from "node:util";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { SessionProvider } from "~/domains/identity";
import AppsPage from "./AppsPage";

const ME = {
  memberId: "0190a000-0000-7000-8000-000000000001",
  householdId: "0190a000-0000-7000-8000-0000000000ff",
  displayName: "Parent A",
};
const HEARTH = "0190a000-0000-7000-8000-0000000000b1";
const RECIPES = "0190a000-0000-7000-8000-0000000000b2";
const SECRET = "Zq9-s3cret-correct-horse";
const PARENT: string[] = [...STARTER_ROLES.parent];
const KID: string[] = [...STARTER_ROLES.kid];
const without = (...permissions: string[]) => PARENT.filter((permission) => !permissions.includes(permission));
const READ = PERMISSION_DESCRIPTIONS["read:calendar@household"];
const CHANGE = PERMISSION_DESCRIPTIONS["update:calendar@household"];

const connected = (changes: Partial<ConnectedApp> = {}): ConnectedApp => ({
  id: HEARTH,
  name: "Hearth",
  scopes: ["read:calendar@household", "update:calendar@household"],
  allowedAt: "2026-12-18T10:00:00.000Z",
  lastUsedAt: null,
  ...changes,
});
const registered = (changes: Partial<RegisteredApp> = {}): RegisteredApp => ({
  id: HEARTH,
  name: "Hearth",
  clientId: "client-1",
  redirectUrls: ["http://localhost:8976/cb"],
  scopes: ["read:calendar@household"],
  registeredBy: "Parent A",
  registeredAt: "2026-12-18T10:00:00.000Z",
  people: 2,
  ...changes,
});

type Reply = { status: number; body: object };
type Request = { method: string; path: string; body?: object };
const ok = (body: object): Reply => ({ status: 200, body });
const refuse = (status: number, code: string, message: string, details?: object): Reply => ({ status, body: { error: { code, message, details } } });
const NOT_FINISHED = "The app can't be used any more, but removing it didn't finish. Try again.";

/** A reply that arrives when the test says so. */
function later() {
  let resolve!: (reply: Reply) => void;
  const promise = new Promise<Reply>((done) => (resolve = done));
  return { promise, resolve };
}

/** The page under the real session, hooks and API client, over a fake server. `server.reply` answers before the defaults. */
function setup({ permissions = PARENT, cognitoDomain = "https://login.example" as string | null } = {}) {
  const server = {
    connected: [connected()],
    registered: [registered()],
    requests: [] as Request[],
    reply: (_request: Request): Reply | Promise<Reply> | undefined => undefined,
  };
  const provider: IdentityProvider = {
    getIdentity: async () => ME,
    signIn: async () => ME,
    signOut: async () => {},
    listSignInChoices: async () => [],
    authHeaders: async () => ({}),
  };
  function standard({ method, path }: Request): Reply {
    if (method === "GET" && path === "/v1/apps/connected") return ok({ apps: server.connected });
    if (method === "GET" && path === "/v1/apps") return ok({ apps: server.registered });
    throw new Error(`No answer for ${method} ${path}`);
  }
  let client: ApiClient;
  const connect = () => ({
    provider,
    openApi: ({ memberId: _memberId, ...events }: { memberId: string; onUnauthenticated: () => void; onSessionChanged: () => void }) =>
      (client = createApiClient({
        baseUrl: "",
        authHeaders: async () => ({}),
        ...events,
        fetch: async (url, init) => {
          if (String(url) === "/v1/me") return Response.json({ ...ME, roleNames: [], permissions });
          const request: Request = { method: init!.method!, path: String(url), body: init?.body ? JSON.parse(String(init.body)) : undefined };
          server.requests.push(request);
          const reply = (await server.reply(request)) ?? standard(request);
          return Response.json(reply.body, { status: reply.status });
        },
      })),
    closeApi: () => {},
  });
  function Page() {
    return (
      <ConnectedAppsProvider client={client}>
        <AppsPage cognitoDomain={cognitoDomain} />
      </ConnectedAppsProvider>
    );
  }
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <ChakraProvider value={defaultSystem}>
      <QueryClientProvider client={queryClient}>
        <SessionProvider connect={connect}>
          <Page />
        </SessionProvider>
      </QueryClientProvider>
    </ChakraProvider>,
  );
  const sent = (method: string) => server.requests.filter((request) => request.method === method);
  return { server, queryClient, sent };
}

const button = (name: string) => screen.findByRole<HTMLButtonElement>("button", { name });
/** Focuses it first, as a real press does, so a dialog knows where to go back to. */
async function press(name: string) {
  const pressed = await button(name);
  pressed.focus();
  fireEvent.click(pressed);
}
const mine = () => screen.findByRole("region", { name: "Apps you've allowed" });
const household = () => screen.findByRole("region", { name: "Registered in this household" });
const heading = () => screen.getByRole("heading", { level: 1, name: "Apps" });
const hasFocus = (element: () => HTMLElement) => waitFor(() => expect(document.activeElement).toBe(element()));
/** An open dialog takes the focus a few frames later. Only then does it give it back on closing. */
const dialogHasFocus = (role: "dialog" | "alertdialog") =>
  waitFor(() => expect(screen.getByRole(role).contains(document.activeElement)).toBe(true));
const dialogGone = () => waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

/** Dialogs start listening for Escape and outside clicks a few frames after they open, and act on a click a frame later. */
async function aFewFrames() {
  for (let frame = 0; frame < 5; frame++) await new Promise((resolve) => requestAnimationFrame(resolve));
  await new Promise((resolve) => setTimeout(resolve, 0));
}

beforeAll(() => {
  // What Chakra's dialogs need and jsdom lacks.
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  Element.prototype.scrollTo ??= () => {};
});
beforeEach(() => void vi.spyOn(window, "scrollTo").mockImplementation(() => {}));
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("the lists", () => {
  it("shows a kid only the apps they allowed, and never asks for the household's", async () => {
    const { server } = setup({ permissions: KID });
    expect(await within(await mine()).findByText("Hearth")).toBeTruthy();
    await aFewFrames();
    expect(screen.queryByRole("region", { name: "Registered in this household" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Register an app" })).toBeNull();
    expect(server.requests.map(({ path }) => path)).toEqual(["/v1/apps/connected"]);
  });

  it("shows a parent both", async () => {
    const { server } = setup();
    server.registered.push(registered({ id: RECIPES, name: "Recipes", people: 1, registeredBy: null }));
    const allowed = await within(await mine()).findByRole("listitem");
    expect(allowed.textContent).toContain(READ);
    expect(allowed.textContent).toContain(CHANGE);
    expect(allowed.textContent).toContain("Never used");
    await within(await household()).findByText("Recipes");
    const [hearth, recipes] = within(await household()).getAllByRole("listitem");
    expect(hearth!.textContent).toContain("Registered by Parent A");
    expect(hearth!.textContent).toContain("2 people");
    expect(recipes!.textContent).toContain("1 person");
    expect(recipes!.textContent).not.toContain("Registered by");
  });

  it.each([
    ["create:app@household", "Register an app"],
    ["remove:app@household", "Remove Hearth"],
  ])("offers what %s allows only with it", async (permission, name) => {
    setup({ permissions: without(permission) });
    await within(await household()).findByText("Hearth");
    expect(screen.queryByRole("button", { name })).toBeNull();
    cleanup();
    setup();
    expect(await button(name)).toBeTruthy();
  });

  it("offers registering to someone who may register but not see the household's apps", async () => {
    const { server } = setup({ permissions: without("read:app@household", "remove:app@household") });
    expect(await button("Register an app")).toBeTruthy();
    await within(await mine()).findByText("Hearth");
    expect(server.requests.map(({ path }) => path)).not.toContain("/v1/apps");
  });

  it("says so when an app can't do anything for you now", async () => {
    const { server } = setup({ permissions: KID });
    server.connected = [connected({ scopes: [] })];
    expect(await screen.findByText(/It can't do anything for you now/)).toBeTruthy();
  });

  it("says so when there are none", async () => {
    const { server } = setup();
    server.connected = [];
    server.registered = [];
    expect(await screen.findByText(/You haven't allowed any apps/)).toBeTruthy();
    expect(await screen.findByText("No apps are registered.")).toBeTruthy();
  });

  it("shows names and scopes as text", async () => {
    const { server } = setup();
    server.connected = [connected({ name: "<b>Hearth</b>", scopes: ["read:<i>x</i>@household"] })];
    server.registered = [registered({ name: "<b>Hearth</b>", registeredBy: "<i>Parent A</i>" })];
    expect(await within(await mine()).findByText("<b>Hearth</b>")).toBeTruthy();
    expect(screen.getByText("read:<i>x</i>@household")).toBeTruthy();
    expect(await within(await household()).findByText("<b>Hearth</b>")).toBeTruthy();
    expect((await household()).textContent).toContain("Registered by <i>Parent A</i>");
  });

  it("offers Retry for the list that can't be loaded, and keeps the other", async () => {
    const { server } = setup();
    server.reply = ({ path }) => (path === "/v1/apps" ? refuse(500, "INTERNAL_ERROR", "Something went wrong.") : undefined);
    expect((await within(await household()).findByRole("alert")).textContent).toContain("Something went wrong.");
    expect(await within(await mine()).findByText("Hearth")).toBeTruthy();
    server.reply = () => undefined;
    await press("Retry");
    expect(await within(await household()).findByText("Hearth")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("disconnecting", () => {
  it("cuts the app off, refreshes the list and moves the focus to the heading", async () => {
    const { server, sent } = setup();
    server.reply = ({ method }) => {
      if (method !== "DELETE") return undefined;
      server.connected = [];
      return ok({ id: HEARTH });
    };
    await press("Disconnect Hearth");
    expect(await screen.findByText(/You haven't allowed any apps/)).toBeTruthy();
    expect(sent("DELETE").map(({ path }) => path)).toEqual([`/v1/apps/${HEARTH}/grant`]);
    await hasFocus(heading);
  });

  it("says why it failed beside the app", async () => {
    const { server } = setup();
    server.reply = ({ method }) => (method === "DELETE" ? refuse(500, "INTERNAL_ERROR", "Something went wrong.") : undefined);
    await press("Disconnect Hearth");
    expect((await within(await mine()).findByRole("alert")).textContent).toContain("Something went wrong.");
    expect((await button("Disconnect Hearth")).disabled).toBe(false);
  });

  /** Disconnects, and gets a 500. Waits until the list has been asked for again and has shown its answer. */
  async function disconnectWithError({ takesEffect }: { takesEffect: boolean }) {
    const { server } = setup();
    const refreshed = later();
    let failed = false;
    server.reply = ({ method, path }) => {
      if (method === "DELETE") {
        failed = true;
        return refuse(500, "INTERNAL_ERROR", "Something went wrong.");
      }
      return failed && path === "/v1/apps/connected" ? refreshed.promise : undefined;
    };
    await press("Disconnect Hearth");
    await within(await mine()).findByRole("alert");
    return { refresh: () => refreshed.resolve(ok({ apps: takesEffect ? [] : [connected({ name: "Hearth 2" })] })) };
  }

  it("moves the focus to the heading when it failed but took effect, once the app has left the list", async () => {
    const { refresh } = await disconnectWithError({ takesEffect: true });
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Disconnect Hearth" }));
    refresh();
    await screen.findByText(/You haven't allowed any apps/);
    await hasFocus(heading);
  });

  it("keeps the focus on the button, beside the error, when it failed and the app is still there", async () => {
    const { refresh } = await disconnectWithError({ takesEffect: false });
    refresh();
    const again = await button("Disconnect Hearth 2"); // the refreshed row
    await aFewFrames();
    expect(document.activeElement).toBe(again);
    expect(within(await mine()).getByRole("alert")).toBeTruthy();
  });

  /** Presses Disconnect, with the answer held back. A browser moves the focus off a disabled button; jsdom has to be told. */
  async function disconnectSlowly() {
    const { server } = setup();
    const answer = later();
    server.reply = ({ method }) => (method === "DELETE" ? answer.promise : undefined);
    await press("Disconnect Hearth");
    const pressed = screen.getByRole<HTMLButtonElement>("button", { name: "Disconnect Hearth" });
    await waitFor(() => expect(pressed.disabled).toBe(true));
    pressed.blur();
    expect(document.activeElement).toBe(document.body);
    return { server, pressed, answer };
  }

  it.each([
    [500, "INTERNAL_ERROR"],
    [403, "FORBIDDEN"],
  ])("gives the button its focus back when a slow disconnect fails with a %i", async (status, code) => {
    const { pressed, answer } = await disconnectSlowly();
    answer.resolve(refuse(status, code, "It failed."));
    await within(await mine()).findByRole("alert");
    await hasFocus(() => pressed);
    expect(pressed.disabled).toBe(false);
  });

  it("gives it back again when a second try fails too", async () => {
    const { server, pressed, answer } = await disconnectSlowly();
    answer.resolve(refuse(500, "INTERNAL_ERROR", "It failed."));
    await hasFocus(() => pressed);
    const second = later();
    server.reply = ({ method }) => (method === "DELETE" ? second.promise : undefined);
    fireEvent.click(pressed);
    await waitFor(() => expect(pressed.disabled).toBe(true));
    pressed.blur();
    second.resolve(refuse(500, "INTERNAL_ERROR", "It failed again."));
    await screen.findByText("It failed again.");
    await hasFocus(() => pressed);
  });

  it("leaves the focus where the person put it while a slow disconnect was failing", async () => {
    const { answer } = await disconnectSlowly();
    const elsewhere = await button("Register an app");
    elsewhere.focus();
    answer.resolve(refuse(500, "INTERNAL_ERROR", "It failed."));
    await within(await mine()).findByRole("alert");
    await aFewFrames();
    expect(document.activeElement).toBe(elsewhere);
  });

  it("moves the focus to the heading when a slow disconnect failed but took effect", async () => {
    const { server, answer } = await disconnectSlowly();
    server.connected = [];
    answer.resolve(refuse(500, "INTERNAL_ERROR", "It failed."));
    await screen.findByText(/You haven't allowed any apps/);
    await hasFocus(heading);
  });

  it("leaves the focus alone when the person has moved on before the app leaves the list", async () => {
    const { refresh } = await disconnectWithError({ takesEffect: true });
    const elsewhere = await button("Register an app");
    elsewhere.focus();
    refresh();
    await screen.findByText(/You haven't allowed any apps/);
    await aFewFrames();
    expect(document.activeElement).toBe(elsewhere);
  });
});

const REDIRECT = "http://localhost:8976/cb";
const submit = () => fireEvent.submit(document.querySelector("form")!);
async function fillIn({ name = "Hearth", addresses = REDIRECT, scopes = [READ] as string[] } = {}) {
  await press("Register an app");
  fireEvent.change(await screen.findByLabelText(/^Name/), { target: { value: name } });
  fireEvent.change(screen.getByLabelText(/^Redirect addresses/), { target: { value: addresses } });
  for (const scope of scopes) {
    const box = screen.getByRole<HTMLInputElement>("checkbox", { name: scope });
    fireEvent.click(box);
    await waitFor(() => expect(box.checked).toBe(true));
  }
}

/** Answers a registration with `SECRET`. */
function registers(server: ReturnType<typeof setup>["server"]) {
  server.reply = ({ method }) => (method === "POST" ? { status: 201, body: { app: registered(), clientSecret: SECRET } } : undefined);
}

describe("registering", () => {
  it("sends the name, each address as typed, and the scopes chosen", async () => {
    const { server, sent } = setup();
    registers(server);
    await fillIn({ name: " Hearth ", addresses: `${REDIRECT}\n\n  https://hearth.example/cb  \n` });
    submit();
    await screen.findByText(SECRET);
    expect(sent("POST")).toEqual([
      {
        method: "POST",
        path: "/v1/apps",
        body: { name: "Hearth", redirectUrls: [REDIRECT, "https://hearth.example/cb"], scopes: ["read:calendar@household"] },
      },
    ]);
  });

  it("offers only the scopes you hold", async () => {
    setup({ permissions: without("update:calendar@household") });
    await press("Register an app");
    await screen.findByRole("dialog");
    expect(screen.getAllByRole("checkbox")).toHaveLength(1);
    expect(screen.getByRole("checkbox", { name: READ })).toBeTruthy();
  });

  it("says so when you hold none an app can have", async () => {
    setup({ permissions: without("read:calendar@household", "update:calendar@household") });
    await press("Register an app");
    expect(await screen.findByText(/You don't have any of the permissions an app can be given/)).toBeTruthy();
    expect((await button("Register")).disabled).toBe(true);
  });

  it("shows a name that is taken beside the name, and keeps the form", async () => {
    const { server } = setup();
    server.reply = ({ method }) => (method === "POST" ? refuse(409, "CONFLICT", "An app with that name is already registered.") : undefined);
    await fillIn();
    submit();
    const message = await screen.findByText("An app with that name is already registered.");
    const name = screen.getByLabelText<HTMLInputElement>(/^Name/);
    expect(name.getAttribute("aria-describedby")!.split(" ")).toContain(message.id);
    expect(name.value).toBe("Hearth");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("says which address is wrong, and that a scope is needed, without sending anything", async () => {
    const { sent } = setup();
    await fillIn({ addresses: `${REDIRECT}\nhttp://hearth.example/cb`, scopes: [] });
    submit();
    expect(await screen.findByText("http://hearth.example/cb: Use an https address, or http on localhost")).toBeTruthy();
    expect(screen.getByText("Choose at least one scope")).toBeTruthy();
    expect(sent("POST")).toEqual([]);
  });

  it("takes the form away when it may have worked, so nobody registers it twice", async () => {
    const { server } = setup();
    server.reply = ({ method }) => (method === "POST" ? refuse(500, "INTERNAL_ERROR", "Something went wrong.") : undefined);
    await fillIn();
    submit();
    const alert = (await screen.findByRole("alert")).textContent;
    expect(alert).toContain("It may have been registered. Close this and check the list.");
    expect(alert).not.toContain("Ask someone");
    expect(document.querySelector("form input")).toBeNull();
    fireEvent.click(screen.getAllByRole("button", { name: "Close" })[0]!);
    await dialogGone();
  });

  it.each(["read:app@household", "remove:app@household"])("then sends someone without %s to whoever manages the apps", async (permission) => {
    const { server } = setup({ permissions: without(permission) });
    server.reply = ({ method }) => (method === "POST" ? refuse(500, "INTERNAL_ERROR", "Something went wrong.") : undefined);
    await fillIn();
    submit();
    const alert = (await screen.findByRole("alert")).textContent;
    expect(alert).toContain("It may have been registered. Ask someone who manages the household's apps");
    expect(alert).not.toContain("check the list");
  });

  it("goes back to the button after Cancel", async () => {
    setup();
    await press("Register an app");
    await dialogHasFocus("dialog");
    await press("Cancel");
    await hasFocus(() => screen.getByRole("button", { name: "Register an app" }));
  });
});

describe("the secret", () => {
  async function register(options?: Parameters<typeof setup>[0]) {
    const page = setup(options);
    registers(page.server);
    await fillIn();
    submit();
    await screen.findByText(SECRET);
    return page;
  }

  it("comes with the client ID and both addresses, and a warning", async () => {
    await register();
    const dialog = within(screen.getByRole("dialog", { name: "Hearth is registered" }));
    expect(dialog.getByText(/can't be shown again/)).toBeTruthy();
    expect(dialog.getByText("client-1")).toBeTruthy();
    expect(dialog.getByText(`${window.location.origin}/connect`)).toBeTruthy();
    expect(dialog.getByText("https://login.example/oauth2/token")).toBeTruthy();
    expect(dialog.getAllByRole("button", { name: /^Copy / })).toHaveLength(4);
  });

  it("says there is no sign-in server with the dev provider, not a broken address", async () => {
    await register({ cognitoDomain: null });
    expect(screen.getByText(/There is no sign-in server here/)).toBeTruthy();
    expect(document.body.textContent).not.toContain("oauth2/token");
    expect(screen.getAllByRole("button", { name: /^Copy / })).toHaveLength(3);
  });

  it("stays on screen after Escape, an outside click and a failed refresh", async () => {
    const { server, queryClient } = await register();
    await aFewFrames();
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    await aFewFrames();
    expect(screen.getByText(SECRET)).toBeTruthy();
    fireEvent.pointerDown(document.body);
    fireEvent.pointerUp(document.body);
    fireEvent.click(document.body);
    await aFewFrames();
    expect(screen.getByText(SECRET)).toBeTruthy();
    server.reply = () => refuse(500, "INTERNAL_ERROR", "Something went wrong.");
    await queryClient.invalidateQueries();
    expect(screen.getByText(SECRET)).toBeTruthy();
  });

  it("is gone from the page and the caches after Done, was never logged, and the focus goes to the heading", async () => {
    const logs = (["log", "info", "warn", "error", "debug"] as const).map((level) => vi.spyOn(console, level));
    const { queryClient } = await register();
    const everything = () =>
      document.documentElement.outerHTML +
      location.href +
      JSON.stringify({ ...localStorage, ...sessionStorage }) +
      JSON.stringify(queryClient.getMutationCache().getAll().map((mutation) => mutation.state)) +
      JSON.stringify(queryClient.getQueryCache().getAll().map((query) => [query.queryKey, query.state]));
    expect(everything()).toContain(SECRET);
    await dialogHasFocus("dialog");
    await press("Done");
    await hasFocus(heading);
    await waitFor(() => expect(everything()).not.toContain(SECRET));
    expect(queryClient.getMutationCache().getAll()).toHaveLength(0);
    // `inspect`, because a logged object would otherwise read "[object Object]".
    expect(inspect(logs.map((log) => log.mock.calls), { depth: null, maxArrayLength: null, maxStringLength: null })).not.toContain(SECRET);
  });

  it("can't be lost by closing the form while it is on its way", async () => {
    const { server } = setup();
    const waiting = later();
    server.reply = ({ method }) => (method === "POST" ? waiting.promise : undefined);
    await fillIn();
    await aFewFrames();
    submit();
    await waitFor(() => expect(screen.getByRole<HTMLButtonElement>("button", { name: "Cancel" }).disabled).toBe(true));
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    await aFewFrames();
    waiting.resolve({ status: 201, body: { app: registered(), clientSecret: SECRET } });
    expect(await screen.findByText(SECRET)).toBeTruthy();
  });
});

describe("removing", () => {
  it("asks first, then removes it and moves the focus to the heading", async () => {
    const { server, sent } = setup();
    server.reply = ({ method }) => {
      if (method !== "DELETE") return undefined;
      server.registered = [];
      return ok({ id: HEARTH });
    };
    await press("Remove Hearth");
    await screen.findByRole("alertdialog", { name: "Remove Hearth?" });
    expect(sent("DELETE")).toEqual([]);
    await dialogHasFocus("alertdialog");
    await press("Remove");
    expect(await screen.findByText("No apps are registered.")).toBeTruthy();
    expect(sent("DELETE").map(({ path }) => path)).toEqual([`/v1/apps/${HEARTH}`]);
    await hasFocus(heading);
  });

  it("goes back to the button after Cancel", async () => {
    setup();
    await press("Remove Hearth");
    await dialogHasFocus("alertdialog");
    await press("Cancel");
    await hasFocus(() => screen.getByRole("button", { name: "Remove Hearth" }));
  });

  /** A removal that cut the app off but didn't finish: the app leaves both lists under the open dialog. */
  async function removeHalfway() {
    const page = setup();
    const { server } = page;
    server.reply = ({ method }) => {
      if (method !== "DELETE") return undefined;
      server.registered = [];
      server.connected = [];
      return refuse(500, "INTERNAL_ERROR", NOT_FINISHED);
    };
    await press("Remove Hearth");
    await dialogHasFocus("alertdialog");
    await press("Remove");
    expect((await screen.findByRole("alert")).textContent).toContain(NOT_FINISHED);
    await waitFor(() => expect(document.body.textContent).toContain("No apps are registered."));
    return page;
  }

  it("keeps the dialog when the app leaves the list after a failure, and Retry sends DELETE again", async () => {
    const { server, sent } = await removeHalfway();
    expect(screen.getByRole("alertdialog", { name: "Remove Hearth?" })).toBeTruthy();
    await press("Retry");
    await waitFor(() => expect(sent("DELETE")).toHaveLength(2));
    expect((await screen.findByRole("alert")).textContent).toContain(NOT_FINISHED);
    server.reply = ({ method }) => (method === "DELETE" ? ok({ id: HEARTH }) : undefined);
    await press("Retry");
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(sent("DELETE").map(({ path }) => path)).toEqual(Array(3).fill(`/v1/apps/${HEARTH}`));
    await hasFocus(heading);
  });

  it("goes to the heading when it is cancelled after such a failure, because the button is gone", async () => {
    await removeHalfway();
    await press("Cancel");
    await hasFocus(heading);
  });
});
