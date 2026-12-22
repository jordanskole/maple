import { inspect } from "node:util";
import { memoryAccountStore, memoryLinkStore } from "@maple/identity/aws";
import { mailboxTokenName } from "@maple/gmail";
import { allowApp, createApp, createMember, createPrismaClient, upsertConnectedMailbox } from "@maple/prisma";
import {
  APP_SCOPES,
  ApiErrorBodySchema,
  hasPermission,
  ListMailboxesResponseSchema,
  MailboxResponseSchema,
  StartGmailConnectResponseSchema,
} from "@maple/schema";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { testHouseholds } from "../automations/test-household.js";
import { createApi } from "../shared/api.js";
import { loadCaller } from "../shared/caller.js";
import { testIdentityOf } from "../shared/test-identity.js";
import { removeMember } from "../team/members.js";
import { cachedGoogleClient, webOriginsFrom } from "./mailboxes.js";
import { MAILBOX_ROUTES } from "./routes.js";
import { memorySecrets } from "./test-secrets.js";

const WEB = "http://localhost:3000";
const CLIENT = { clientId: "client-for-tests", clientSecret: "client-secret-for-tests" };
const GMAIL_READONLY = "https://www.googleapis.com/auth/gmail.readonly";
const DIDNT_WORK = "That connection didn't work. Try again.";
const NOT_SET_UP = "Gmail isn't set up for this household yet.";

/**
 * Google, as far as connecting goes. Each code exchange hands out a new refresh token; `address` and `scope` are what
 * the next one grants. `revoked` lists the tokens revoked, `failRevoke` makes revoking fail, and `invalidAtGoogle` answers
 * as Google does for a token already revoked there (or expired).
 */
function fakeGoogle(address: string) {
  const state = { address, scope: GMAIL_READONLY, failRevoke: false, invalidAtGoogle: false, issued: 0 };
  const exchanges: URLSearchParams[] = [];
  const revoked: string[] = [];
  const addressOf = new Map<string, string>(); // access token -> address
  const json = (body: object, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  const fetchImpl: typeof fetch = async (input, init) => {
    const url = String(input);
    const form = new URLSearchParams(typeof init?.body === "string" ? init.body : "");
    if (url === "https://oauth2.googleapis.com/token" && form.get("grant_type") === "authorization_code") {
      exchanges.push(form);
      state.issued += 1;
      const refreshToken = `refresh-token-${state.issued}-SECRET`;
      addressOf.set(`access-for-${refreshToken}`, state.address);
      return json({ access_token: `access-for-${refreshToken}`, refresh_token: refreshToken, scope: state.scope });
    }
    if (url === "https://oauth2.googleapis.com/token" && form.get("grant_type") === "refresh_token") {
      return json({ access_token: `access-for-${form.get("refresh_token")}` });
    }
    if (url === "https://gmail.googleapis.com/gmail/v1/users/me/profile") {
      const token = new Headers(init?.headers).get("authorization")?.replace("Bearer ", "") ?? "";
      const address = addressOf.get(token);
      return address ? json({ emailAddress: address }) : json({ error: "unauthorized" }, 401);
    }
    if (url === "https://oauth2.googleapis.com/revoke") {
      if (state.failRevoke) return json({ error: "server_error" }, 500);
      if (state.invalidAtGoogle) return json({ error: "invalid_token", error_description: "Token expired or revoked" }, 400);
      revoked.push(form.get("token") ?? "");
      return json({});
    }
    return json({ error: "not_found" }, 404);
  };
  return { state, exchanges, revoked, fetchImpl, calls: () => exchanges.length + revoked.length };
}

describe("webOriginsFrom", () => {
  it("turns the stack's comma-separated web URLs into origins", () => {
    expect(webOriginsFrom("http://localhost:3000/, https://maple.example/ ,")).toEqual(["http://localhost:3000", "https://maple.example"]);
  });
});

describe("cachedGoogleClient", () => {
  it("keeps a client found, and reads again after none or a failure", async () => {
    const read = vi
      .fn<() => Promise<typeof CLIENT | null>>()
      .mockRejectedValueOnce(new Error("AccessDeniedException"))
      .mockResolvedValueOnce(null)
      .mockResolvedValue(CLIENT);
    const google = cachedGoogleClient(read);
    await expect(google()).rejects.toThrow("AccessDeniedException");
    expect(await google()).toBeNull();
    expect(await google()).toEqual(CLIENT);
    expect(await google()).toEqual(CLIENT);
    expect(read).toHaveBeenCalledTimes(3);
  });
});

describe("the mailbox routes and connected apps", () => {
  // Review Focus 3, without a database: no route is marked for apps, and no app scope is a mail permission.
  it("a connected app can't reach any mailbox route", () => {
    for (const route of MAILBOX_ROUTES) {
      const reachable =
        route.guard === "signed-in" ? route.apps === true : route.guard.every((permission) => hasPermission([...APP_SCOPES], permission));
      expect(reachable, `${route.method} ${route.path}`).toBe(false);
    }
    expect(MAILBOX_ROUTES.map((route) => `${route.method} ${route.path}`).sort()).toEqual([
      "DELETE /v1/mailboxes/:id",
      "GET /v1/mailboxes",
      "POST /v1/mailboxes/gmail/finish",
      "POST /v1/mailboxes/gmail/start",
    ]);
  });
});

describe.skipIf(!process.env.DATABASE_URL)("the mailbox API (local Postgres)", () => {
  const prisma = createPrismaClient();
  const households = testHouseholds(prisma);

  afterEach(() => void vi.restoreAllMocks());
  afterAll(async () => {
    await households.cleanUp();
    await prisma.$disconnect();
  });

  /** A household with a second parent, the routes on a fake Google and a memory store, and calls to them. */
  async function setUp({ withClient = true, readClient }: { withClient?: boolean; readClient?: () => Promise<typeof CLIENT | null> } = {}) {
    const home = await households.create();
    const parentRole = await prisma.role.findUniqueOrThrow({ where: { householdId_name: { householdId: home.id, name: "parent" } } });
    const otherParentId = (await createMember(prisma, { householdId: home.id, displayName: "parent B", roleIds: [parentRole.id] })).id;
    // `otherConnectedWithAddress` looks across every household, so each test has addresses of its own.
    const school = `school-${home.id}@example.com`;
    const personal = `parent-${home.id}@example.com`;
    const google = fakeGoogle(school);
    const secrets = memorySecrets();
    const deps = {
      prisma,
      secrets: secrets.store,
      google: readClient ?? (async () => (withClient ? CLIENT : null)),
      webOrigins: [WEB, "https://maple.example"],
      fetchImpl: google.fetchImpl,
    };
    const api = createApi(MAILBOX_ROUTES, { ...deps, identityOf: testIdentityOf });
    const responses: string[] = [];
    const call = async (as: string, method: string, path: string, { body, clientId }: { body?: object; clientId?: string } = {}) => {
      const response = await api.request(path, {
        method,
        headers: { "x-test-member": as, "content-type": "application/json", ...(clientId === undefined ? {} : { "x-test-app": clientId }) },
        body: body && JSON.stringify(body),
      });
      responses.push(await response.clone().text());
      return response;
    };
    const start = (as: string, origin = WEB) => call(as, "POST", "/v1/mailboxes/gmail/start", { body: { origin } });
    /** The `state` Google would send back, from the address `start` returned. */
    const stateOf = async (response: Response) => {
      const url = new URL(StartGmailConnectResponseSchema.parse(await response.json()).url);
      return { url, state: url.searchParams.get("state") ?? "" };
    };
    const finish = (as: string, state: string, code = "code-from-google") => call(as, "POST", "/v1/mailboxes/gmail/finish", { body: { code, state } });
    /** Start and finish, as the person would. */
    const connect = async (as: string) => {
      const { state } = await stateOf(await start(as));
      const response = await finish(as, state);
      expect(response.status).toBe(200);
      return MailboxResponseSchema.parse(await response.json()).mailbox;
    };
    const list = async (as: string) => ListMailboxesResponseSchema.parse(await (await call(as, "GET", "/v1/mailboxes")).json());
    const disconnect = (as: string, id: string) => call(as, "DELETE", `/v1/mailboxes/${id}`);
    const rows = (memberId: string) => prisma.mailbox.findMany({ where: { memberId } });
    const errorOf = async (response: Response) => ApiErrorBodySchema.parse(await response.json()).error;
    return { home, school, personal, otherParentId, google, secrets, deps, call, start, stateOf, finish, connect, list, disconnect, rows, errorOf, responses };
  }

  it("connects: start then finish stores the token under the member's path and lists the mailbox", async () => {
    const t = await setUp();
    t.google.state.address = t.school.toUpperCase();

    const started = await t.start(t.home.parentId, `${WEB}/somewhere?x=1`);
    expect(started.status).toBe(200);
    expect(started.headers.get("cache-control")).toBe("no-store");
    const { url, state } = await t.stateOf(started);
    expect(url.origin + url.pathname).toBe("https://accounts.google.com/o/oauth2/v2/auth");
    expect(url.searchParams.get("redirect_uri")).toBe(`${WEB}/connections/gmail`);
    expect(url.searchParams.get("client_id")).toBe(CLIENT.clientId);
    expect(state).not.toBe("");

    const finished = await t.finish(t.home.parentId, state);
    expect(finished.status).toBe(200);
    expect(finished.headers.get("cache-control")).toBe("no-store");
    const { mailbox } = MailboxResponseSchema.parse(await finished.json());
    expect(mailbox).toMatchObject({ provider: "gmail", address: t.school, status: "connected" });

    // The code is exchanged with the same return address and the verifier saved with the attempt.
    const [exchange] = t.google.exchanges;
    expect(exchange?.get("redirect_uri")).toBe(`${WEB}/connections/gmail`);
    expect(exchange?.get("code")).toBe("code-from-google");
    expect(exchange?.get("code_verifier")?.length).toBeGreaterThan(40);

    expect([...t.secrets.values]).toEqual([[mailboxTokenName(t.home.parentId, mailbox.id), "refresh-token-1-SECRET"]]);
    expect(await t.list(t.home.parentId)).toEqual({ gmailAvailable: true, mailboxes: [mailbox] });
    // The attempt is used up.
    expect(await prisma.mailboxConnectAttempt.count({ where: { memberId: t.home.parentId } })).toBe(0);
  });

  it("refuses a reused, expired or someone else's state, and stores nothing", async () => {
    const t = await setUp();
    const refused = async (as: string, state: string) => {
      const response = await t.finish(as, state);
      expect(response.status).toBe(400);
      expect(await t.errorOf(response)).toEqual({ code: "VALIDATION_ERROR", message: DIDNT_WORK });
    };

    // Never started.
    await refused(t.home.parentId, "a-state-nobody-started");

    // Someone else's: the other parent can't finish it, and it is used up.
    const theirs = (await t.stateOf(await t.start(t.home.parentId))).state;
    await refused(t.otherParentId, theirs);
    await refused(t.home.parentId, theirs);

    // Expired.
    const expired = (await t.stateOf(await t.start(t.home.parentId))).state;
    await prisma.mailboxConnectAttempt.updateMany({ where: { memberId: t.home.parentId }, data: { expiresAt: new Date(Date.now() - 1000) } });
    await refused(t.home.parentId, expired);

    // Nothing reached Google and nothing was stored.
    expect(t.google.calls()).toBe(0);
    expect(t.secrets.values.size).toBe(0);
    expect(await t.rows(t.home.parentId)).toEqual([]);
    expect(await t.rows(t.otherParentId)).toEqual([]);

    // Reused: the first finish connects, the second is refused and changes nothing.
    const once = (await t.stateOf(await t.start(t.home.parentId))).state;
    expect((await t.finish(t.home.parentId, once)).status).toBe(200);
    await refused(t.home.parentId, once);
    expect(t.google.exchanges).toHaveLength(1);
    expect(t.secrets.values.size).toBe(1);
  });

  it("refuses when gmail.readonly wasn't granted", async () => {
    const t = await setUp();
    t.google.state.scope = "openid";
    const { state } = await t.stateOf(await t.start(t.home.parentId));

    const response = await t.finish(t.home.parentId, state);
    expect(response.status).toBe(400);
    expect(await t.errorOf(response)).toEqual({ code: "VALIDATION_ERROR", message: DIDNT_WORK });
    expect(t.secrets.values.size).toBe(0);
    expect(await t.rows(t.home.parentId)).toEqual([]);
    // Not revoked: without the address there is no telling whether another mailbox shares Google's grant.
    expect(t.google.revoked).toEqual([]);
  });

  it("doesn't revoke when Google's profile can't be read", async () => {
    const t = await setUp();
    vi.spyOn(console, "error").mockImplementation(() => {});
    t.google.state.address = "";
    const { state } = await t.stateOf(await t.start(t.home.parentId));

    expect((await t.finish(t.home.parentId, state)).status).toBe(500);
    expect(t.secrets.values.size).toBe(0);
    expect(await t.rows(t.home.parentId)).toEqual([]);
    // Without the address there is no telling whether another mailbox shares Google's grant.
    expect(t.google.revoked).toEqual([]);
  });

  it("refuses an origin that isn't one of the web app's", async () => {
    const t = await setUp();
    for (const origin of ["https://evil.example", "http://localhost:3001", "https://maple.example.evil.example", "not an address", "null"]) {
      const response = await t.start(t.home.parentId, origin);
      expect(response.status, origin).toBe(400);
      expect((await t.errorOf(response)).code).toBe("VALIDATION_ERROR");
    }
    expect(await prisma.mailboxConnectAttempt.count({ where: { memberId: t.home.parentId } })).toBe(0);

    // The deployed site works as well as the local one.
    const deployed = await t.stateOf(await t.start(t.home.parentId, "https://maple.example"));
    expect(deployed.url.searchParams.get("redirect_uri")).toBe("https://maple.example/connections/gmail");
  });

  it("says Gmail isn't set up when there is no Google client", async () => {
    const t = await setUp({ withClient: false });
    const response = await t.start(t.home.parentId);
    expect(response.status).toBe(409);
    expect(await t.errorOf(response)).toEqual({ code: "CONFLICT", message: NOT_SET_UP });
    expect(await t.list(t.home.parentId)).toEqual({ gmailAvailable: false, mailboxes: [] });
    expect(await prisma.mailboxConnectAttempt.count({ where: { memberId: t.home.parentId } })).toBe(0);
  });

  it("reads the Google client for the list only for someone who may connect mail", async () => {
    const read = vi.fn(async () => CLIENT);
    const t = await setUp({ readClient: read });
    expect(await t.list(t.home.kidId)).toEqual({ gmailAvailable: false, mailboxes: [] });
    expect(read).not.toHaveBeenCalled();
    expect(await t.list(t.home.parentId)).toEqual({ gmailAvailable: true, mailboxes: [] });
    expect(read).toHaveBeenCalledTimes(1);
  });

  it("still lists, and disconnects, when the Google client can't be read", async () => {
    let failing = false;
    const fault = "AccessDeniedException: not allowed on arn:aws:ssm:us-east-2:000000000000:parameter/maple/google/oauth-client";
    const t = await setUp({ readClient: async () => (failing ? Promise.reject(new Error(fault)) : CLIENT) });
    const mailbox = await t.connect(t.home.parentId);
    failing = true;
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);

    const response = await t.call(t.home.parentId, "GET", "/v1/mailboxes");
    expect(response.status).toBe(200);
    expect(ListMailboxesResponseSchema.parse(await response.json())).toEqual({ gmailAvailable: false, mailboxes: [mailbox] });
    // The call is named; the fault (and its ARN) is not.
    expect(logged).toHaveBeenCalledWith("Reading the Google client for the mailbox list failed");
    expect(inspect(logged.mock.calls)).not.toContain("arn:aws");

    expect((await t.disconnect(t.home.parentId, mailbox.id)).status).toBe(200);
    expect((await t.list(t.home.parentId)).mailboxes).toEqual([{ ...mailbox, status: "disconnected" }]);
  });

  it("connecting the same address again keeps the mailbox id", async () => {
    const t = await setUp();
    const first = await t.connect(t.home.parentId);
    t.google.state.address = t.school.replace("school", "SCHOOL");
    const again = await t.connect(t.home.parentId);
    expect(again.id).toBe(first.id);
    expect(t.secrets.values.get(mailboxTokenName(t.home.parentId, first.id))).toBe("refresh-token-2-SECRET");

    // Reconnecting clears the mark Google's refusal left.
    await prisma.mailbox.update({ where: { id: first.id }, data: { needsReconnect: true } });
    expect((await t.list(t.home.parentId)).mailboxes[0]?.status).toBe("needsReconnect");
    expect((await t.connect(t.home.parentId)).status).toBe("connected");

    // And after disconnecting, the same id comes back.
    expect((await t.disconnect(t.home.parentId, first.id)).status).toBe(200);
    expect((await t.list(t.home.parentId)).mailboxes).toEqual([expect.objectContaining({ id: first.id, status: "disconnected" })]);
    const back = await t.connect(t.home.parentId);
    expect(back).toMatchObject({ id: first.id, status: "connected" });
    expect(t.secrets.values.get(mailboxTokenName(t.home.parentId, first.id))).toBe("refresh-token-4-SECRET");
    expect(await t.rows(t.home.parentId)).toHaveLength(1);
  });

  // Review Focus 1: revoking may cut off every token maple holds for the Google account, the other parent's too.
  it("disconnecting doesn't revoke at Google while another person has the same address connected", async () => {
    const t = await setUp();
    const mine = await t.connect(t.home.parentId);
    const theirs = await t.connect(t.otherParentId);
    expect(theirs.address).toBe(mine.address);

    const response = await t.disconnect(t.home.parentId, mine.id);
    expect(response.status).toBe(200);
    expect(MailboxResponseSchema.parse(await response.json()).mailbox).toMatchObject({ id: mine.id, status: "disconnected" });
    expect(t.google.revoked).toEqual([]);
    expect([...t.secrets.values.keys()]).toEqual([mailboxTokenName(t.otherParentId, theirs.id)]);
    expect((await t.list(t.otherParentId)).mailboxes).toEqual([theirs]);

    // The last one to go revokes.
    expect((await t.disconnect(t.otherParentId, theirs.id)).status).toBe(200);
    expect(t.google.revoked).toEqual(["refresh-token-2-SECRET"]);
  });

  it("disconnecting revokes when nobody else has the address", async () => {
    const t = await setUp();
    const mailbox = await t.connect(t.home.parentId);
    // Another person's disconnected mailbox with the address doesn't count.
    t.google.state.address = mailbox.address;
    const theirs = await t.connect(t.otherParentId);
    expect((await t.disconnect(t.otherParentId, theirs.id)).status).toBe(200);
    expect(t.google.revoked).toEqual([]);

    expect((await t.disconnect(t.home.parentId, mailbox.id)).status).toBe(200);
    expect(t.google.revoked).toEqual(["refresh-token-1-SECRET"]);
    expect(t.secrets.values.size).toBe(0);

  });

  it("a failed revoke keeps the token and answers with an error, so the mailbox is disconnected but the grant can be retried", async () => {
    const t = await setUp();
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const mailbox = await t.connect(t.home.parentId);
    t.google.state.failRevoke = true;

    const response = await t.disconnect(t.home.parentId, mailbox.id);
    expect(response.status).toBe(500);
    expect(await t.errorOf(response)).toEqual({ code: "INTERNAL_ERROR", message: "Gmail couldn't be disconnected. Try again." });
    expect((await t.list(t.home.parentId)).mailboxes).toEqual([{ ...mailbox, status: "disconnected" }]);
    expect(t.secrets.values.get(mailboxTokenName(t.home.parentId, mailbox.id))).toBe("refresh-token-1-SECRET");
    expect(t.google.revoked).toEqual([]);
    expect(errors).toHaveBeenCalledWith(expect.stringContaining(mailbox.id));
  });

  it("repeating a disconnect whose revoke failed revokes with the kept token, then deletes it", async () => {
    const t = await setUp();
    vi.spyOn(console, "error").mockImplementation(() => {});
    const mailbox = await t.connect(t.home.parentId);
    t.google.state.failRevoke = true;
    expect((await t.disconnect(t.home.parentId, mailbox.id)).status).toBe(500);
    // Failing again changes nothing.
    expect((await t.disconnect(t.home.parentId, mailbox.id)).status).toBe(500);
    expect(t.secrets.values.size).toBe(1);

    t.google.state.failRevoke = false;
    const response = await t.disconnect(t.home.parentId, mailbox.id);
    expect(response.status).toBe(200);
    expect(MailboxResponseSchema.parse(await response.json()).mailbox).toMatchObject({ id: mailbox.id, status: "disconnected" });
    expect(t.google.revoked).toEqual(["refresh-token-1-SECRET"]);
    expect(t.secrets.values.size).toBe(0);
  });

  it("disconnects a mailbox whose access was already removed at Google, and deletes its token", async () => {
    const t = await setUp();
    const mailbox = await t.connect(t.home.parentId);
    t.google.state.invalidAtGoogle = true;

    const response = await t.disconnect(t.home.parentId, mailbox.id);
    expect(response.status).toBe(200);
    expect(MailboxResponseSchema.parse(await response.json()).mailbox).toMatchObject({ id: mailbox.id, status: "disconnected" });
    expect(t.secrets.values.size).toBe(0);
  });

  it("revokes before deleting the token, so a failed delete leaves a token to retry with", async () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const t = await setUp();
    const mailbox = await t.connect(t.home.parentId);
    t.secrets.failing.delete = true;
    expect((await t.disconnect(t.home.parentId, mailbox.id)).status).toBe(500);
    expect(t.google.revoked).toEqual(["refresh-token-1-SECRET"]);
    expect(t.secrets.values.size).toBe(1);
    expect((await t.list(t.home.parentId)).mailboxes[0]?.status).toBe("disconnected");
    errors.mockRestore();

    t.secrets.failing.delete = false;
    expect((await t.disconnect(t.home.parentId, mailbox.id)).status).toBe(200);
    expect(t.secrets.values.size).toBe(0);
  });

  it("someone else's mailbox is a 404 on delete", async () => {
    const t = await setUp();
    const mailbox = await t.connect(t.home.parentId);
    const elsewhere = await households.create();
    for (const [as, id] of [
      [t.otherParentId, mailbox.id],
      [elsewhere.parentId, mailbox.id],
      [t.home.parentId, "not-a-uuid"],
      [t.home.parentId, "01890a5d-ac96-774b-bcce-b302099a8057"],
    ] as const) {
      const response = await t.disconnect(as, id);
      expect(response.status, `${as} ${id}`).toBe(404);
      expect((await t.errorOf(response)).code).toBe("NOT_FOUND");
    }
    expect((await t.list(t.home.parentId)).mailboxes).toEqual([mailbox]);
    expect(t.secrets.values.size).toBe(1);
    expect(t.google.revoked).toEqual([]);
  });

  it("a kid can't start a connection", async () => {
    const t = await setUp();
    const started = await t.start(t.home.kidId);
    expect(started.status).toBe(403);
    expect(await prisma.mailboxConnectAttempt.count({ where: { memberId: t.home.kidId } })).toBe(0);
    // Nor finish one.
    const { state } = await t.stateOf(await t.start(t.home.parentId));
    expect((await t.finish(t.home.kidId, state)).status).toBe(403);
  });

  it("someone who lost read:mail@self can still list and disconnect", async () => {
    const t = await setUp();
    // Connected while they could; the kid role never had it, so this stands for losing it.
    const row = await upsertConnectedMailbox(prisma, { memberId: t.home.kidId, provider: "gmail", address: t.personal });
    await t.secrets.store.put(mailboxTokenName(t.home.kidId, row.id), "kid-refresh-token-SECRET");

    const listed = await t.list(t.home.kidId);
    expect(listed.mailboxes).toEqual([expect.objectContaining({ id: row.id, address: t.personal, status: "connected" })]);
    expect((await t.disconnect(t.home.kidId, row.id)).status).toBe(200);
    expect(t.secrets.values.size).toBe(0);
    expect(t.google.revoked).toEqual(["kid-refresh-token-SECRET"]);
  });

  it("removing a person disconnects their mailboxes", async () => {
    const t = await setUp();
    const shared = await t.connect(t.home.parentId);
    const theirShared = await t.connect(t.otherParentId);
    t.google.state.address = t.personal;
    const theirOwn = await t.connect(t.otherParentId);

    const accounts = { store: memoryAccountStore(), links: memoryLinkStore(), generatePassword: () => "Pw-for-tests-1" };
    const teamDeps = { prisma, accounts, secrets: t.secrets.store, fetchImpl: t.google.fetchImpl };
    const caller = await loadCaller(prisma, { memberId: t.home.parentId, clientId: null });
    await removeMember(teamDeps, caller, t.otherParentId);

    const after = await t.rows(t.otherParentId);
    expect(after.map((row) => row.disconnectedAt !== null)).toEqual([true, true]);
    // Their own address is revoked; the shared one isn't, because the first parent still has it.
    expect(t.google.revoked).toEqual(["refresh-token-3-SECRET"]);
    expect([...t.secrets.values.keys()]).toEqual([mailboxTokenName(t.home.parentId, shared.id)]);
    expect(theirShared.id).not.toBe(shared.id);
    expect(theirOwn.status).toBe("connected");
  });

  it("a failure disconnecting a removed person's mailboxes is logged and doesn't undo the removal", async () => {
    const t = await setUp();
    const mailbox = await t.connect(t.otherParentId);
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    t.secrets.failing.delete = true;

    const accounts = { store: memoryAccountStore(), links: memoryLinkStore(), generatePassword: () => "Pw-for-tests-1" };
    const caller = await loadCaller(prisma, { memberId: t.home.parentId, clientId: null });
    const removed = await removeMember({ prisma, accounts, secrets: t.secrets.store, fetchImpl: t.google.fetchImpl }, caller, t.otherParentId);
    expect(removed.removedAt).not.toBeNull();
    expect(errors).toHaveBeenCalledWith(expect.stringContaining(mailbox.id), expect.anything());
  });

  it("a failed revoke while removing a person is logged and leaves the token stored", async () => {
    const t = await setUp();
    const mailbox = await t.connect(t.otherParentId);
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    t.google.state.failRevoke = true;

    const accounts = { store: memoryAccountStore(), links: memoryLinkStore(), generatePassword: () => "Pw-for-tests-1" };
    const caller = await loadCaller(prisma, { memberId: t.home.parentId, clientId: null });
    const removed = await removeMember({ prisma, accounts, secrets: t.secrets.store, fetchImpl: t.google.fetchImpl }, caller, t.otherParentId);
    expect(removed.removedAt).not.toBeNull();
    expect((await t.rows(t.otherParentId)).map((row) => row.disconnectedAt !== null)).toEqual([true]);
    expect(t.secrets.values.get(mailboxTokenName(t.otherParentId, mailbox.id))).toBe("refresh-token-1-SECRET");
    expect(errors).toHaveBeenCalledWith(expect.stringContaining(mailbox.id));
  });

  it("a connected app can't reach any mailbox route", async () => {
    const t = await setUp();
    const mailbox = await t.connect(t.home.parentId);
    const clientId = `client-${mailbox.id}`;
    const app = await createApp(prisma, {
      householdId: t.home.id,
      name: "Every scope",
      clientId,
      redirectUrls: ["https://app.example/callback"],
      scopes: [...APP_SCOPES],
      createdById: t.home.parentId,
    });
    await allowApp(prisma, { appId: app.id, memberId: t.home.parentId, scopes: app.scopes });

    const { state } = await t.stateOf(await t.start(t.home.parentId));
    const asApp = { clientId };
    for (const response of [
      await t.call(t.home.parentId, "GET", "/v1/mailboxes", asApp),
      await t.call(t.home.parentId, "POST", "/v1/mailboxes/gmail/start", { ...asApp, body: { origin: WEB } }),
      await t.call(t.home.parentId, "POST", "/v1/mailboxes/gmail/finish", { ...asApp, body: { code: "code", state } }),
      await t.call(t.home.parentId, "DELETE", `/v1/mailboxes/${mailbox.id}`, asApp),
    ]) {
      expect(response.status).toBe(403);
    }
    expect((await t.list(t.home.parentId)).mailboxes).toEqual([mailbox]);
    expect(t.google.exchanges).toHaveLength(1);
  });

  it("a token that can't be stored leaves no connected mailbox and no grant", async () => {
    const t = await setUp();
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    t.secrets.failing.put = true;
    const { state } = await t.stateOf(await t.start(t.home.parentId));

    const response = await t.finish(t.home.parentId, state);
    expect(response.status).toBe(500);
    expect((await t.rows(t.home.parentId)).map((row) => row.disconnectedAt !== null)).toEqual([true]);
    expect(t.google.revoked).toEqual(["refresh-token-1-SECRET"]);
    expect(errors).toHaveBeenCalled();
  });

  it("reconnecting keeps the old token and mailbox when the new token can't be stored", async () => {
    const t = await setUp();
    vi.spyOn(console, "error").mockImplementation(() => {});
    const mailbox = await t.connect(t.home.parentId);
    t.secrets.failing.put = true;
    const { state } = await t.stateOf(await t.start(t.home.parentId));

    expect((await t.finish(t.home.parentId, state)).status).toBe(500);
    expect((await t.list(t.home.parentId)).mailboxes).toEqual([mailbox]);
    expect(t.secrets.values.get(mailboxTokenName(t.home.parentId, mailbox.id))).toBe("refresh-token-1-SECRET");
    // The new token shares the old one's grant at Google, so it isn't revoked.
    expect(t.google.revoked).toEqual([]);
  });

  it("no response, error or log line contains the token", async () => {
    const t = await setUp();
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});

    // Connected, then a revoke that fails, then a token that can't be stored, then a profile call that fails.
    const mailbox = await t.connect(t.home.parentId);
    t.google.state.failRevoke = true;
    await t.disconnect(t.home.parentId, mailbox.id);
    t.secrets.failing.put = true;
    await t.finish(t.home.parentId, (await t.stateOf(await t.start(t.home.parentId))).state);
    t.secrets.failing.put = false;
    t.google.state.address = "";
    const { state } = await t.stateOf(await t.start(t.home.parentId));
    expect((await t.finish(t.home.parentId, state, "the-secret-code")).status).toBe(500);

    expect(errors).toHaveBeenCalled();
    const logs = errors.mock.calls.map((args) => inspect(args, { depth: 10 })).join("\n");
    const everything = [...t.responses, logs].join("\n");
    for (const secret of ["SECRET", "access-for-", "the-secret-code", CLIENT.clientSecret]) {
      expect(everything, secret).not.toContain(secret);
    }
    // The state is in the address `start` answers with, and only there.
    expect([...t.responses.filter((body) => !body.startsWith('{"url":')), logs].join("\n")).not.toContain(state);
  });
});
