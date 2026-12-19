// @vitest-environment jsdom
import { ChakraProvider, defaultSystem } from "@chakra-ui/react";
import { createApiClient, SessionChangedError, type ApiClient, type IdentityProvider } from "@maple/identity";
import { ADDED_WITHOUT_SIGN_IN, STARTER_ROLES, type HouseholdRole, type TeamMember } from "@maple/schema";
import { TeamProvider } from "@maple/team";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { SessionProvider, useSession } from "~/domains/identity";
import AddPersonDialog from "./AddPersonDialog";
import ResetPasswordDialog from "./ResetPasswordDialog";
import SignInDialog from "./SignInDialog";
import TeamPage from "./TeamPage";

const HOUSEHOLD = "0190a000-0000-7000-8000-0000000000ff";
const PARENT_A = "0190a000-0000-7000-8000-000000000001";
const PARENT_B = "0190a000-0000-7000-8000-000000000002";
const KID = "0190a000-0000-7000-8000-000000000003";
const PASSWORD = "Zq9-correct-horse-battery";

const parent: HouseholdRole = { id: "0190a000-0000-7000-8000-0000000000a1", name: "parent", permissions: [...STARTER_ROLES.parent] };
const kid: HouseholdRole = { id: "0190a000-0000-7000-8000-0000000000a2", name: "kid", permissions: [...STARTER_ROLES.kid] };
const owner: HouseholdRole = { id: "0190a000-0000-7000-8000-0000000000a3", name: "owner", permissions: ["delete:household@household"] };

const person = (id: string, displayName: string, changes: Partial<TeamMember> = {}): TeamMember => ({
  id,
  displayName,
  roles: [kid],
  account: { username: displayName.toLowerCase().replace(" ", "-") },
  removedAt: null,
  ...changes,
});

type Reply = { status: number; body: unknown };
type Request = { as: string; method: string; path: string; body: unknown };
const ok = (body: unknown): Reply => ({ status: 200, body });
const refuse = (status: number, code: string, message: string, details?: unknown): Reply => ({ status, body: { error: { code, message, details } } });

/** A reply that arrives when the test says so. */
function later() {
  let resolve!: (reply: Reply) => void;
  const promise = new Promise<Reply>((done) => (resolve = done));
  return { promise, resolve };
}

/** The page under the real session and API client, over a fake server. `server.reply` answers before the defaults. */
function setup(page = <TeamPage />) {
  const server = {
    members: [person(PARENT_A, "Parent A", { roles: [parent] }), person(KID, "Kid 1")],
    roles: [parent, kid],
    requests: [] as Request[],
    reply: (_request: Request): Reply | Promise<Reply> | undefined => undefined,
  };
  let current: string | null = PARENT_A;
  const provider: IdentityProvider = {
    getIdentity: async () => (current ? { memberId: current, householdId: HOUSEHOLD, displayName: "From the token" } : null),
    signIn: async (options) => {
      current = options!.memberId!;
      return { memberId: current, householdId: HOUSEHOLD, displayName: "From the token" };
    },
    signOut: async () => {
      await new Promise((resolve) => setTimeout(resolve, 50)); // long enough to see what the page shows meanwhile
      current = null;
    },
    listSignInChoices: async () => [
      { memberId: PARENT_A, displayName: "Choose A" },
      { memberId: PARENT_B, displayName: "Choose B" },
    ],
    authHeaders: async (memberId) => {
      if (memberId !== current) throw new SessionChangedError();
      return { "x-member": memberId };
    },
  };
  const fetch: typeof globalThis.fetch = async (url, init) => {
    const request = {
      as: new Headers(init?.headers).get("x-member")!,
      method: init!.method!,
      path: String(url),
      body: init?.body ? JSON.parse(String(init.body)) : undefined,
    };
    server.requests.push(request);
    const reply = (await server.reply(request)) ?? standard(request);
    return new Response(JSON.stringify(reply.body), { status: reply.status });
  };
  function standard({ as, method, path }: Request): Reply {
    if (path === "/v1/me") {
      const me = server.members.find((member) => member.id === as);
      return ok({ memberId: as, householdId: HOUSEHOLD, displayName: me?.displayName ?? "Parent B", roleNames: [], permissions: parent.permissions });
    }
    if (method === "GET" && path === "/v1/members") return ok(server.members);
    if (method === "GET" && path === "/v1/roles") return ok(server.roles);
    throw new Error(`No answer for ${method} ${path}`);
  }

  let client: ApiClient;
  const connect = () => ({
    provider,
    openApi: ({ memberId, ...events }: { memberId: string; onUnauthenticated: () => void; onSessionChanged: () => void }) =>
      (client = createApiClient({ baseUrl: "", authHeaders: () => provider.authHeaders(memberId), ...events, fetch })),
    closeApi: () => {},
  });
  function Page() {
    const { member, switchTo } = useSession();
    return (
      <TeamProvider client={client}>
        <header>
          Signed in as {member.displayName}
          <button onClick={() => void switchTo(PARENT_B)}>Switch to B</button>
        </header>
        <input aria-label="A draft elsewhere on the page" />
        {page}
      </TeamProvider>
    );
  }
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const signInAs = (memberId: string) => void (current = memberId);
  render(
    <ChakraProvider value={defaultSystem}>
      <QueryClientProvider client={queryClient}>
        <SessionProvider connect={connect}>
          <Page />
        </SessionProvider>
      </QueryClientProvider>
    </ChakraProvider>,
  );
  return { server, queryClient, signInAs };
}

const button = (name: string | RegExp) => screen.findByRole("button", { name });
const click = async (name: string | RegExp) => fireEvent.click(await button(name));
const type = async (label: RegExp, value: string) => fireEvent.change(await screen.findByLabelText(label), { target: { value } });
const submit = () => fireEvent.submit(document.querySelector("form")!);

/** Dialogs start listening for Escape and outside clicks a few frames after they open, and act on a click a frame later. */
async function aFewFrames() {
  for (let frame = 0; frame < 5; frame++) await new Promise((resolve) => requestAnimationFrame(resolve));
  await new Promise((resolve) => setTimeout(resolve, 0));
}

async function clickOutside() {
  await aFewFrames();
  fireEvent.pointerDown(document.body);
  fireEvent.pointerUp(document.body);
  fireEvent.click(document.body);
  await aFewFrames();
}

async function pressEscape() {
  await aFewFrames();
  fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
  await aFewFrames();
}

async function choose(name: string, item: string) {
  const trigger = await button(`Actions for ${name}`);
  trigger.focus();
  fireEvent.keyDown(trigger, { key: "Enter" });
  fireEvent.click(await screen.findByRole("menuitem", { name: item }));
}

async function fillInNewPerson() {
  await click("Add person");
  await fillInForm();
}

async function fillInForm() {
  await type(/^Name/, "Kid 2");
  await type(/^Username/, "kid-2");
  fireEvent.click(await screen.findByRole("checkbox", { name: "kid" }));
  await addIsDisabled(false);
}

const addIsDisabled = (disabled: boolean) =>
  waitFor(() => expect(screen.getByRole("button", { name: "Add" }).hasAttribute("disabled")).toBe(disabled));

beforeAll(() => {
  // What Chakra's menus and dialogs need and jsdom lacks.
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  Element.prototype.scrollTo ??= () => {};
  Element.prototype.scrollIntoView ??= () => {};
});

beforeEach(() => void vi.spyOn(window, "scrollTo").mockImplementation(() => {}));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("the list", () => {
  it("shows people, marks you, and folds removed people away", async () => {
    const { server } = setup();
    server.members.push(person(PARENT_B, "Parent B", { removedAt: "2026-12-11T00:00:00.000Z" }));
    const you = (await screen.findByText(/\(you\)/)).closest("li")!;
    expect(within(you).getByText("parent-a")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Removed (1)" }).getAttribute("aria-expanded")).toBe("false");
  });

  it("offers Retry when it can't be loaded, and recovers", async () => {
    const { server } = setup();
    server.reply = ({ path }) => (path === "/v1/members" ? refuse(500, "INTERNAL_ERROR", "Something went wrong.") : undefined);
    expect((await screen.findByRole("alert")).textContent).toContain("Something went wrong.");
    server.reply = () => undefined;
    await click("Retry");
    expect(await screen.findByText("Kid 1")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("never shows the previous person's list, and asks as the new person", async () => {
    const { server } = setup();
    await screen.findByText("Kid 1");
    const waiting = later();
    server.reply = ({ path }) => (path === "/v1/members" ? waiting.promise : undefined);
    await click("Switch to B");
    await screen.findByText(/Signed in as Parent B/);
    expect(screen.queryByText("Kid 1")).toBeNull();
    await waitFor(() => expect(server.requests.at(-1)).toMatchObject({ as: PARENT_B, path: "/v1/members" }));
    waiting.resolve(ok([person(KID, "Seen by B")]));
    expect(await screen.findByText("Seen by B")).toBeTruthy();
  });

  it("shows why a restore was refused beside the person", async () => {
    const { server } = setup();
    server.members = [person(KID, "Kid 1", { removedAt: "2026-12-11T00:00:00.000Z" })];
    await click("Removed (1)");
    server.reply = ({ path }) => (path.endsWith("/restore") ? refuse(403, "FORBIDDEN", "You don't have permission.") : undefined);
    await click("Restore Kid 1");
    expect((await screen.findByRole("alert")).textContent).toContain("You don't have permission.");
  });
});

const hasFocus = (element: () => HTMLElement) => waitFor(() => expect(document.activeElement).toBe(element()));
const heading = () => screen.getByRole("heading", { name: "Team" });

describe("focus", () => {
  it("goes to the heading once someone is removed, and back to the menu button after Cancel", async () => {
    const { server } = setup();
    await choose("Kid 1", "Remove");
    await click("Cancel");
    await hasFocus(() => screen.getByRole("button", { name: "Actions for Kid 1" }));

    await choose("Kid 1", "Remove");
    server.reply = ({ method }) => {
      if (method !== "DELETE") return undefined;
      server.members = [server.members[0]!, person(KID, "Kid 1", { removedAt: "2026-12-11T00:00:00.000Z" })];
      return ok(server.members[1]);
    };
    await waitFor(() => expect(screen.getByRole("alertdialog").contains(document.activeElement)).toBe(true));
    await click("Remove");
    await hasFocus(heading);
  });

  it("goes to the heading once someone is restored", async () => {
    const { server } = setup();
    server.members = [person(KID, "Kid 1", { removedAt: "2026-12-11T00:00:00.000Z" })];
    await click("Removed (1)");
    server.reply = ({ path }) => {
      if (!path.endsWith("/restore")) return undefined;
      server.members = [person(KID, "Kid 1")];
      return ok(server.members[0]);
    };
    const restore = await button("Restore Kid 1");
    restore.focus();
    fireEvent.click(restore);
    await hasFocus(heading);
  });

  it("waits on the Change roles dialog, then goes to the first role that can be chosen", async () => {
    const { server } = setup();
    server.roles = [owner, parent, kid];
    const waiting = later();
    server.reply = ({ path }) => (path === "/v1/roles" ? waiting.promise : undefined);
    await choose("Kid 1", "Change roles");
    await hasFocus(() => screen.getByRole("dialog"));
    waiting.resolve(ok(server.roles));
    await hasFocus(() => screen.getByRole("checkbox", { name: "parent" }));
  });
});

describe("a new password", () => {
  function preparePassword() {
    const page = setup();
    page.server.reply = ({ path }) =>
      path.endsWith("/password") ? ok({ member: person(KID, "Kid 1"), username: "kid-1", password: PASSWORD }) : undefined;
    const openPassword = async () => {
      await choose("Kid 1", "Reset password");
      await click("Reset password");
      await screen.findByText(PASSWORD);
    };
    return { ...page, openPassword };
  }

  async function reset() {
    const page = preparePassword();
    await page.openPassword();
    return page;
  }

  it("stays on screen after an outside click or Escape, which close an ordinary dialog", async () => {
    const { openPassword } = preparePassword();
    for (const tryToClose of [clickOutside, pressEscape]) {
      await choose("Kid 1", "Rename");
      await screen.findByRole("dialog");
      await tryToClose();
      expect(screen.queryByRole("dialog")).toBeNull();
    }

    await openPassword();
    for (const tryToClose of [clickOutside, pressEscape]) {
      await tryToClose();
      expect(screen.getByText(PASSWORD)).toBeTruthy();
    }
  });

  it("is gone from the page and the caches once Done closes the dialog, and the focus goes to the heading", async () => {
    const { queryClient } = await reset();
    const everything = () =>
      document.documentElement.outerHTML +
      location.href +
      JSON.stringify({ ...localStorage, ...sessionStorage }) +
      JSON.stringify(queryClient.getMutationCache().getAll().map((mutation) => mutation.state)) +
      JSON.stringify(queryClient.getQueryCache().getAll().map((query) => [query.queryKey, query.state]));
    expect(everything()).toContain(PASSWORD);

    await waitFor(() => expect(screen.getByRole("dialog").contains(document.activeElement)).toBe(true));
    await click("Done");
    await hasFocus(heading);
    await waitFor(() => expect(everything()).not.toContain(PASSWORD));
    expect(queryClient.getMutationCache().getAll()).toHaveLength(0);
  });

  it("stays on screen when the list refresh fails under it", async () => {
    const { server, queryClient } = await reset();
    server.reply = ({ path }) => (path === "/v1/members" ? refuse(500, "INTERNAL_ERROR", "Something went wrong.") : undefined);
    await queryClient.invalidateQueries();
    expect(screen.getByText(PASSWORD)).toBeTruthy();
  });

  it("says so again on a second copy, and only beside the last one copied", async () => {
    await reset(); // jsdom has neither the Clipboard API nor the copy command
    const shown = () => screen.getAllByRole("status").map((status) => status.textContent);
    const failed = expect.stringContaining("Couldn't copy");
    await click("Copy password");
    await waitFor(() => expect(shown()).toEqual(["", failed]));
    await click("Copy password");
    expect(shown()).toEqual(["", ""]); // emptied, so that the same words are announced again
    await waitFor(() => expect(shown()).toEqual(["", failed]));
    await click("Copy username");
    await waitFor(() => expect(shown()).toEqual([failed, ""]));
  });

  it.each([
    ["adding", (onClose: () => void) => <AddPersonDialog onClose={onClose} />, fillInForm],
    ["setting up sign-in", (onClose: () => void) => <SignInDialog member={person(KID, "Kid 1")} onClose={onClose} />, () => type(/^Username/, "kid-1")],
    ["a reset", (onClose: () => void) => <ResetPasswordDialog member={person(KID, "Kid 1")} onClose={onClose} />, () => button("Reset password")],
  ])("is dropped by Done itself after %s, even if the dialog stays mounted", async (_name, dialog, fill) => {
    const onClose = vi.fn(); // a parent that ignores it, so only the mutation's reset() can drop the password
    const { server, queryClient } = setup(dialog(onClose));
    server.reply = ({ method }) => (method === "POST" ? ok({ member: person(KID, "Kid 1"), username: "kid-1", password: PASSWORD }) : undefined);
    await fill();
    submit();
    await screen.findByText(PASSWORD);
    await click("Done");
    expect(onClose).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.queryByText(PASSWORD)).toBeNull());
    expect(queryClient.getMutationCache().getAll()).toHaveLength(0);
  });

  it("can't be lost by closing the form while it is on its way", async () => {
    const { server } = setup();
    const waiting = later();
    server.reply = ({ path }) => (path.endsWith("/password") ? waiting.promise : undefined);
    await choose("Kid 1", "Reset password");
    await click("Reset password");
    await waitFor(() => expect(screen.getByRole("button", { name: "Cancel" }).hasAttribute("disabled")).toBe(true));
    fireEvent.keyDown(screen.getByRole("alertdialog"), { key: "Escape" });
    waiting.resolve(ok({ member: person(KID, "Kid 1"), username: "kid-1", password: PASSWORD }));
    expect(await screen.findByText(PASSWORD)).toBeTruthy();
  });
});

describe("adding a person", () => {
  it.each([
    [409, "CONFLICT", `${ADDED_WITHOUT_SIGN_IN} That username is already taken.`],
    [500, "INTERNAL_ERROR", ADDED_WITHOUT_SIGN_IN],
  ])("that half-finishes with a %i says so, takes the form away, and lists them with Set up sign-in", async (status, code, message) => {
    const { server } = setup();
    await fillInNewPerson();
    server.reply = ({ method, path }) => {
      if (method !== "POST" || path !== "/v1/members") return undefined;
      server.members = [...server.members, person(PARENT_B, "Kid 2", { account: null })];
      return refuse(status, code, message);
    };
    submit();
    expect((await screen.findByRole("alert")).textContent).toContain(message);
    expect(document.querySelector("form input")).toBeNull();
    expect(screen.queryByRole("button", { name: "Add" })).toBeNull();
    expect(screen.queryByText(/They may have been added/)).toBeNull();
    fireEvent.click(screen.getAllByRole("button", { name: "Close" })[0]!);
    expect(await button("Set up sign-in for Kid 2")).toBeTruthy();
  });

  it("puts each field error beside its field", async () => {
    const { server } = setup();
    await fillInNewPerson();
    await type(/^Email/, "nope");
    server.reply = ({ method }) =>
      method === "POST"
        ? refuse(400, "VALIDATION_ERROR", "The request is not valid.", [
            { path: "username", message: "Use 2 to 32 letters" },
            { path: "email", message: "Invalid email address" },
          ])
        : undefined;
    submit();
    const described = async (label: RegExp) => {
      const input = await screen.findByLabelText(label);
      const ids = input.getAttribute("aria-describedby")?.split(" ") ?? [];
      return ids.map((id) => document.getElementById(id)?.textContent).join(" ");
    };
    await screen.findByText("Invalid email address");
    expect(await described(/^Username/)).toContain("Use 2 to 32 letters");
    expect(await described(/^Email/)).toContain("Invalid email address");
    expect(await described(/^Name/)).toBe("");
    expect(screen.queryByText("The request is not valid.")).toBeNull();
  });

  it("needs a role, and sends no email when none was typed", async () => {
    const { server } = setup();
    await fillInNewPerson();
    const kidBox = screen.getByRole("checkbox", { name: "kid" });
    fireEvent.click(kidBox);
    await addIsDisabled(true);
    fireEvent.click(kidBox);
    await addIsDisabled(false);
    server.reply = ({ method }) =>
      method === "POST" ? ok({ member: person(PARENT_B, "Kid 2"), username: "kid-2", password: PASSWORD }) : undefined;
    submit();
    await screen.findByText(PASSWORD);
    expect(server.requests.find(({ method }) => method === "POST")?.body).toEqual({
      displayName: "Kid 2",
      username: "kid-2",
      roleIds: [kid.id],
    });
  });
});

describe("a failure that may have happened after the work was done", () => {
  const reset = {
    name: "a reset",
    open: () => choose("Kid 1", "Reset password"),
    line: "The password may have changed. Reset it again to get one that works.",
  };
  const add = {
    name: "an add",
    open: fillInNewPerson,
    line: "They may have been added. Close this and check the list. If they have a username, use Reset password; if not, use Set up sign-in.",
  };
  const setUp = {
    name: "setting up sign-in",
    open: async () => {
      await click("Set up sign-in for Kid 3");
      await type(/^Username/, "kid-3");
    },
    line: "It may have worked. If the list shows a username, use Reset password.",
  };
  const unreachable = {
    failure: "an unreachable server",
    answer: (): Reply => {
      throw new TypeError("Failed to fetch");
    },
    message: "Maple can't reach its server.",
  };
  const broken = {
    failure: "a 500",
    answer: () => refuse(500, "INTERNAL_ERROR", "Something went wrong."),
    message: "Something went wrong.",
  };
  const refused = {
    failure: "a refusal",
    answer: () => refuse(403, "FORBIDDEN", "You don't have permission."),
    message: "You don't have permission.",
  };

  /** Submit the dialog, and give the text of the alert that the answer leads to. */
  async function fail({ open }: { open: () => Promise<void> }, answer: () => Reply) {
    const { server } = setup();
    server.members.push(person(PARENT_B, "Kid 3", { account: null }));
    await open();
    await waitFor(() => expect(document.querySelector("form")).toBeTruthy());
    server.reply = ({ method }) => (method === "POST" ? answer() : undefined);
    submit();
    return (await screen.findByRole("alert")).textContent;
  }

  const each = (...failures: (typeof broken)[]) => [reset, add, setUp].flatMap((dialog) => failures.map((failure) => ({ ...dialog, ...failure })));

  it.each(each(unreachable, broken))("says what may have happened: $name, $failure", async ({ open, answer, message, line }) => {
    const alert = await fail({ open }, answer);
    expect(alert).toContain(message);
    expect(alert).toContain(line);
  });

  it.each(each(refused))("says only why after $failure: $name", async ({ open, answer, message }) => {
    expect(await fail({ open }, answer)).toBe(message);
    expect(document.querySelector("form button[type=submit]")).toBeTruthy();
  });

  it.each([unreachable, broken])("takes the add form away after $failure, so nobody is added twice", async ({ answer }) => {
    await fail(add, answer);
    expect(document.querySelector("form input")).toBeNull();
    expect(screen.queryByRole("button", { name: "Add" })).toBeNull();
    fireEvent.click(screen.getAllByRole("button", { name: "Close" })[0]!);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });
});

describe("roles", () => {
  it("disables one you can't give, with the reason", async () => {
    const { server } = setup();
    server.roles = [parent, kid, owner];
    await choose("Kid 1", "Change roles");
    const box = await screen.findByRole("checkbox", { name: /^owner/ });
    expect(box.hasAttribute("disabled")).toBe(true);
    expect(box.closest("label")!.textContent).toContain("permissions you don't have");
    expect(screen.getByRole("checkbox", { name: "parent" }).hasAttribute("disabled")).toBe(false);
  });
});

it.each(["Reset password", "Remove"])("%s says that the person's connected apps will be disconnected", async (action) => {
  setup();
  await choose("Kid 1", action);
  expect((await screen.findByRole("alertdialog")).textContent).toContain("Their connected apps will be disconnected.");
});

describe("a role you could not give", () => {
  it("can be kept or taken away when the person already has it", async () => {
    const { server } = setup();
    // The role gained a permission since the list loaded: the person holds it, and you could not give it now.
    server.roles = [parent, { ...kid, permissions: [...kid.permissions, ...owner.permissions] }];
    await choose("Kid 1", "Change roles");
    const box = async () => (await screen.findByRole("checkbox", { name: /^kid/ })) as HTMLInputElement;
    expect((await box()).disabled).toBe(false);
    expect((await box()).checked).toBe(true);
    for (const checked of [false, true, false]) {
      fireEvent.click(await box());
      await waitFor(async () => expect((await box()).checked).toBe(checked));
    }
    fireEvent.click(screen.getByRole("checkbox", { name: "parent" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Save" }).hasAttribute("disabled")).toBe(false));
    server.reply = ({ method }) => (method === "PUT" ? ok(person(KID, "Kid 1", { roles: [parent] })) : undefined);
    submit();
    await waitFor(() => expect(server.requests.find(({ method }) => method === "PUT")?.body).toEqual({ roleIds: [parent.id] }));
  });
});

describe("other people's changes", () => {
  it("shows the server's message in the dialog and refreshes the list", async () => {
    const { server } = setup();
    await choose("Kid 1", "Change username");
    const before = server.requests.filter(({ path }) => path === "/v1/members").length;
    server.reply = ({ method }) => (method === "PUT" ? refuse(409, "CONFLICT", "This person was removed. Restore them first.") : undefined);
    submit();
    expect((await screen.findByRole("alert")).textContent).toContain("This person was removed. Restore them first.");
    await waitFor(() => expect(server.requests.filter(({ path }) => path === "/v1/members").length).toBe(before + 1));
  });

  it("goes back to sign-in on a 401, with no error in the dialog", async () => {
    const { server } = setup();
    await choose("Kid 1", "Rename");
    server.reply = ({ method }) => (method === "PATCH" ? refuse(401, "UNAUTHENTICATED", "Sign in to continue.") : undefined);
    const seen: string[] = [];
    const watch = new MutationObserver(() => seen.push(document.body.textContent));
    watch.observe(document.body, { childList: true, subtree: true });
    submit();
    expect(await button("Choose A")).toBeTruthy();
    watch.disconnect();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(seen.join()).not.toContain("Sign in to continue.");
  });

  it("starts again as the new person when another tab switched, with no error and nothing sent", async () => {
    const { server, signInAs } = setup();
    await choose("Kid 1", "Rename");
    signInAs(PARENT_B);
    submit();
    await screen.findByText(/Signed in as Parent B/);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(server.requests.some(({ method }) => method === "PATCH")).toBe(false);
  });
});

it("shows your new name everywhere after you rename yourself, and leaves the rest of the page alone", async () => {
  const { server } = setup();
  await screen.findByText(/Signed in as Parent A/);
  const draft = await screen.findByLabelText("A draft elsewhere on the page");
  fireEvent.change(draft, { target: { value: "not sent yet" } });
  await choose("Parent A", "Rename");
  await type(/^Name/, "Parent Z");
  server.reply = ({ method }) => {
    if (method !== "PATCH") return undefined;
    server.members = [person(PARENT_A, "Parent Z", { roles: [parent] })];
    return ok(server.members[0]);
  };
  submit();
  expect(await screen.findByText(/Signed in as Parent Z/)).toBeTruthy();
  expect(draft.isConnected).toBe(true);
  expect((draft as HTMLInputElement).value).toBe("not sent yet");
  expect(screen.queryByRole("dialog")).toBeNull();
});
