import { randomUUID } from "node:crypto";
import { inspect } from "node:util";
import { AccountError, memoryAccountStore, memoryLinkStore, prismaLinkStore, setUpAccount, type Accounts } from "@maple/identity/aws";
import { allowApp, createApp, createMember, createPrismaClient, ensureStarterRoles, findGrant, findMember, type PrismaClient } from "@maple/prisma";
import { ApiErrorBodySchema, CredentialsResponseSchema, PERMISSIONS, TeamMemberSchema, type TeamMember } from "@maple/schema";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { memorySecrets } from "../mailboxes/test-secrets.js";
import { createApi } from "../shared/api.js";
import { loadCaller } from "../shared/caller.js";
import { testIdentityOf } from "../shared/test-identity.js";
import { TEAM_ROUTES } from "./app.js";
import { assignRoles, removeMember, resetMemberPassword, restoreMember } from "./members.js";

const SELF = "You can't do this to yourself.";
const HOLDS_MORE = "This person has permissions you don't have.";
const NOT_HELD = "You can't give a role with permissions you don't have.";
const NO_SUCH_PERSON = "There is no such person in your household.";

type Call = { method: string; path: string; body?: unknown };

/** One valid call to every route that acts on a person. */
const callsOn = (id: string, roleId: string): Call[] => [
  { method: "POST", path: `/v1/members/${id}/account`, body: { username: "someone-new" } },
  { method: "PATCH", path: `/v1/members/${id}`, body: { displayName: "Someone New" } },
  { method: "PUT", path: `/v1/members/${id}/username`, body: { username: "someone-new" } },
  { method: "PUT", path: `/v1/members/${id}/roles`, body: { roleIds: [roleId] } },
  { method: "POST", path: `/v1/members/${id}/password` },
  { method: "DELETE", path: `/v1/members/${id}` },
  { method: "POST", path: `/v1/members/${id}/restore` },
];

describe.skipIf(!process.env.DATABASE_URL)("changing the team (local Postgres)", () => {
  const prisma = createPrismaClient();
  const householdIds: string[] = [];

  /** A household of its own for each test: two parents and a kid, all with a sign-in. */
  async function newTeam(client: PrismaClient = prisma, links = memoryLinkStore()) {
    const { id: householdId } = await prisma.household.create({ data: { name: `Test household ${randomUUID()}` } });
    householdIds.push(householdId);
    await ensureStarterRoles(prisma, householdId);
    const roles = await prisma.role.findMany({ where: { householdId } });
    const parentRole = roles.find((r) => r.name === "parent")!.id;
    const kidRole = roles.find((r) => r.name === "kid")!.id;

    let passwords = 0;
    const accounts: Accounts = {
      store: memoryAccountStore(),
      links,
      generatePassword: () => `Secret-for-tests-${(passwords += 1)}`,
    };
    const deps = { prisma: client, accounts, secrets: memorySecrets().store };
    const app = createApi(TEAM_ROUTES, { ...deps, identityOf: testIdentityOf });

    const person = async (displayName: string, roleIds: string[], username?: string) => {
      const { id } = await createMember(prisma, { householdId, displayName, roleIds });
      if (username) await setUpAccount(accounts, { memberId: id, username });
      return id;
    };
    const newRole = async (name: string, permissions: string[]) =>
      (await prisma.role.create({ data: { householdId, name, permissions } })).id;

    const parentA = await person("Parent A", [parentRole], "parent-a");
    const parentB = await person("Parent B", [parentRole], "parent-b");
    const kid = await person("Kid 1", [kidRole], "kid-1");

    const call = (as: string, { method, path, body }: Call) =>
      app.request(path, {
        method,
        headers: { "x-test-member": as, ...(body === undefined ? {} : { "content-type": "application/json" }) },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
    const listed = async (as = parentA): Promise<TeamMember[]> =>
      z.array(TeamMemberSchema).parse(await (await call(as, { method: "GET", path: "/v1/members" })).json());
    const listedPerson = async (id: string) => (await listed()).find((m) => m.id === id);
    const sub = async (id: string) => (await accounts.links.findLinkByMember(id))!.providerUserId;
    const cognitoName = async (id: string) => (await accounts.store.findBySub(await sub(id)))!.username;

    // One app for the household. `connect` is the person allowing it; `grantRows` counts the rows, which `findGrant` can't:
    // it is null for a removed person whatever the rows hold.
    const clientId = `client-${randomUUID()}`;
    const connectedApp = await createApp(prisma, {
      householdId,
      name: "Test app",
      clientId,
      redirectUrls: ["https://app.example.test/callback"],
      scopes: [PERMISSIONS.READ_MEMBER_HOUSEHOLD],
      createdById: parentA,
    });
    const connect = (memberId: string) => allowApp(prisma, { appId: connectedApp.id, memberId, scopes: [PERMISSIONS.READ_MEMBER_HOUSEHOLD] });
    const connected = async (memberId: string) => (await findGrant(prisma, clientId, memberId)) !== null;
    const grantRows = (memberId: string) => prisma.appGrant.count({ where: { memberId } });

    return { householdId, parentRole, kidRole, parentA, parentB, kid, accounts, deps, person, newRole, call, listed, listedPerson, sub, cognitoName, connect, connected, grantRows };
  }

  async function expectError(res: Response, status: number, message?: string | RegExp) {
    const text = await res.text();
    expect(res.status, text).toBe(status);
    const { error } = ApiErrorBodySchema.parse(JSON.parse(text));
    if (message !== undefined) expect(error.message).toMatch(typeof message === "string" ? new RegExp(`^${message}$`) : message);
    return error;
  }

  async function expectMember(res: Response): Promise<TeamMember> {
    const text = await res.text();
    expect(res.status, text).toBe(200);
    return TeamMemberSchema.parse(JSON.parse(text));
  }

  async function expectCredentials(res: Response, status: number) {
    const text = await res.text();
    expect(res.status, text).toBe(status);
    expect(res.headers.get("cache-control")).toBe("no-store");
    return CredentialsResponseSchema.parse(JSON.parse(text));
  }

  afterEach(() => void vi.restoreAllMocks());

  afterAll(async () => {
    const where = { householdId: { in: householdIds } };
    await prisma.appGrant.deleteMany({ where: { member: where } });
    await prisma.app.deleteMany({ where });
    await prisma.identityLink.deleteMany({ where: { member: where } });
    await prisma.memberRole.deleteMany({ where: { member: where } });
    await prisma.member.deleteMany({ where });
    await prisma.principal.deleteMany({ where });
    await prisma.role.deleteMany({ where });
    await prisma.household.deleteMany({ where: { id: { in: householdIds } } });
    await prisma.$disconnect();
  });

  it("guards each route with the permissions in the design", () => {
    const { CREATE_MEMBER_HOUSEHOLD, ASSIGN_ROLE_HOUSEHOLD, UPDATE_MEMBER_HOUSEHOLD, REMOVE_MEMBER_HOUSEHOLD } = PERMISSIONS;
    const guards = Object.fromEntries(TEAM_ROUTES.filter((r) => r.method !== "GET").map((r) => [`${r.method} ${r.path}`, r.guard]));
    expect(guards).toEqual({
      "POST /v1/members": [CREATE_MEMBER_HOUSEHOLD, ASSIGN_ROLE_HOUSEHOLD],
      "POST /v1/members/:id/account": [CREATE_MEMBER_HOUSEHOLD],
      "PATCH /v1/members/:id": [UPDATE_MEMBER_HOUSEHOLD],
      "PUT /v1/members/:id/username": [UPDATE_MEMBER_HOUSEHOLD],
      "PUT /v1/members/:id/roles": [ASSIGN_ROLE_HOUSEHOLD],
      "POST /v1/members/:id/password": [UPDATE_MEMBER_HOUSEHOLD],
      "DELETE /v1/members/:id": [REMOVE_MEMBER_HOUSEHOLD],
      "POST /v1/members/:id/restore": [REMOVE_MEMBER_HOUSEHOLD],
    });
  });

  describe("adding", () => {
    const add = (body: object): Call => ({ method: "POST", path: "/v1/members", body });

    it("adds a person with roles and returns the password once, with Cache-Control: no-store", async () => {
      const t = await newTeam();
      const res = await t.call(t.parentA, add({ displayName: "Kid 2", username: "Kid-2", roleIds: [t.kidRole] }));
      const created = await expectCredentials(res, 201);
      expect(created).toMatchObject({ username: "kid-2", member: { displayName: "Kid 2", account: { username: "kid-2" }, removedAt: null } });
      expect(created.member.roles.map((r) => r.name)).toEqual(["kid"]);
      expect(await t.listedPerson(created.member.id)).toEqual(created.member);

      const list = JSON.stringify(await t.listed());
      expect(list).not.toContain(created.password);
      expect(JSON.stringify(created)).not.toContain(await t.sub(created.member.id));
      expect(JSON.stringify(created)).not.toContain(await t.cognitoName(created.member.id));
    });

    it("keeps the person without a sign-in when Cognito fails, says so, and POST /account finishes it", async () => {
      const t = await newTeam();
      const log = vi.spyOn(console, "error").mockImplementation(() => {});
      const down = new Error("Cognito is down");
      vi.spyOn(t.accounts.store, "createUser").mockRejectedValueOnce(down);
      const res = await t.call(t.parentA, add({ displayName: "Kid 2", username: "kid-2", roleIds: [t.kidRole] }));
      const error = await expectError(res, 500, "They were added, but sign-in isn't set up yet.");
      expect(error).toEqual({ code: "INTERNAL_ERROR", message: error.message });
      expect(log).toHaveBeenCalledExactlyOnceWith("Unhandled error", "POST /v1/members", down);

      const person = (await t.listed()).find((m) => m.displayName === "Kid 2")!;
      expect(person.account).toBeNull();

      const path = `/v1/members/${person.id}/account`;
      const done = await expectCredentials(await t.call(t.parentA, { method: "POST", path, body: { username: "kid-2" } }), 201);
      expect(done.username).toBe("kid-2");
      expect(await t.listedPerson(person.id)).toEqual(done.member);
      await expectError(await t.call(t.parentA, { method: "POST", path, body: { username: "kid-2b" } }), 409);
    });

    it.each([
      ["username-taken", "That username is already taken."],
      ["email-taken", "That email is already used by another account."],
    ] as const)("says they were added when the sign-in is refused: %s", async (code, message) => {
      const t = await newTeam();
      // Taken between the check and the write.
      vi.spyOn(t.accounts.store, "setAttributes").mockRejectedValueOnce(new AccountError(code, message));
      const body = { displayName: "Kid 2", username: "kid-2", email: "kid-2@example.com", roleIds: [t.kidRole] };
      const error = await expectError(await t.call(t.parentA, add(body)), 409);
      expect(error).toEqual({ code: "CONFLICT", message: `They were added, but sign-in isn't set up yet. ${message}` });
      expect((await t.listed()).find((m) => m.displayName === "Kid 2")?.account).toBeNull();
    });

    it("setting up sign-in for an existing person keeps its own errors", async () => {
      const t = await newTeam();
      vi.spyOn(console, "error").mockImplementation(() => {});
      const setUp = { method: "POST", path: `/v1/members/${await t.person("Kid 2", [t.kidRole])}/account`, body: { username: "kid-1" } };
      await expectError(await t.call(t.parentA, setUp), 409, "That username is already taken.");
      vi.spyOn(t.accounts.store, "createUser").mockRejectedValueOnce(new Error("Cognito is down"));
      await expectError(await t.call(t.parentA, { ...setUp, body: { username: "kid-2" } }), 500, "Something went wrong.");
    });

    it("refuses a taken username or email before creating the person", async () => {
      const t = await newTeam();
      const input = { displayName: "Kid 2", username: "kid-2", email: "kid-2@example.com", roleIds: [t.kidRole] };
      await expectCredentials(await t.call(t.parentA, add(input)), 201);
      const before = await prisma.principal.count({ where: { householdId: t.householdId } });

      await expectError(await t.call(t.parentA, add({ ...input, displayName: "Kid 3", email: undefined })), 409, /username/);
      await expectError(await t.call(t.parentA, add({ ...input, displayName: "Kid 3", username: "kid-3" })), 409, /email/);
      expect(await prisma.principal.count({ where: { householdId: t.householdId } })).toBe(before);
    });

    it("409 when the name is in use, naming Restore when it belongs to a removed person", async () => {
      const t = await newTeam();
      const createUser = vi.spyOn(t.accounts.store, "createUser");
      // The username is taken too: the name comes first, because Restore is the useful answer.
      const again = add({ displayName: "Kid 1", username: "kid-1", roleIds: [t.kidRole] });
      expect((await expectError(await t.call(t.parentA, again), 409, /name/)).message).not.toContain("Restore");
      await expectMember(await t.call(t.parentA, { method: "DELETE", path: `/v1/members/${t.kid}` }));
      await expectError(await t.call(t.parentA, again), 409, /Restore/);
      expect(createUser).not.toHaveBeenCalled();
    });

    it("two people added at once under one name: one is created, the other is a 409", async () => {
      const t = await newTeam();
      const results = await Promise.all(
        ["kid-2", "kid-3"].map((username) => t.call(t.parentA, add({ displayName: "Kid 2", username, roleIds: [t.kidRole] }))),
      );
      expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
      expect((await t.listed()).filter((m) => m.displayName === "Kid 2")).toHaveLength(1);
    });

    it("400 for a role that isn't in the household, a missing role and a bad body, writing nothing", async () => {
      const t = await newTeam();
      const other = await newTeam();
      const input = { displayName: "Kid 2", username: "kid-2" };
      for (const roleIds of [[randomUUID()], [other.kidRole], [t.kidRole, other.kidRole]]) {
        await expectError(await t.call(t.parentA, add({ ...input, roleIds })), 400, /role/);
        const assign = { method: "PUT", path: `/v1/members/${t.kid}/roles`, body: { roleIds } };
        await expectError(await t.call(t.parentA, assign), 400, /role/);
      }
      await expectError(await t.call(t.parentA, add({ ...input, roleIds: [] })), 400);
      expect(await t.listed()).toHaveLength(3);
      expect((await t.listedPerson(t.kid))?.roles.map((r) => r.id)).toEqual([t.kidRole]);
    });
  });

  describe.each([
    ["in memory", memoryLinkStore],
    ["in Postgres", () => prismaLinkStore(prisma)],
  ])("sign-in set up twice at once, links %s", (_name, links) => {
    it("gives the person one account, and leaves the other username free to use", async () => {
      const t = await newTeam(prisma, links());
      const person = await t.person("Kid 2", [t.kidRole]);
      // Hold both requests until each has seen that the person has no account yet.
      const findLinkByMember = t.accounts.links.findLinkByMember;
      let checked = 0;
      let release!: () => void;
      const bothChecked = new Promise<void>((resolve) => (release = resolve));
      const held = vi.spyOn(t.accounts.links, "findLinkByMember").mockImplementation(async (memberId) => {
        const link = await findLinkByMember(memberId);
        checked += 1;
        if (checked === 2) release();
        await bothChecked;
        return link;
      });

      const setUp = (id: string, username: string) =>
        t.call(t.parentA, { method: "POST", path: `/v1/members/${id}/account`, body: { username } });
      const usernames = ["kid-2a", "kid-2b"];
      const results = await Promise.all(usernames.map((username) => setUp(person, username)));
      held.mockRestore();

      expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
      const won = results.findIndex((r) => r.status === 201);
      await expectError(results[1 - won]!, 409, "This person already has an account.");
      const { member } = await expectCredentials(results[won]!, 201);
      expect(member.account).toEqual({ username: usernames[won] });
      expect(await t.listedPerson(person)).toEqual(member);

      const owners = await Promise.all((await t.accounts.store.list()).map((user) => t.accounts.links.findLink(user.sub)));
      expect(owners.filter((link) => link?.memberId === person)).toHaveLength(1);

      // The other account is linked to nobody, so someone else's set-up adopts it.
      const accountCount = owners.length;
      const other = await t.person("Kid 3", [t.kidRole]);
      await expectCredentials(await setUp(other, usernames[1 - won]!), 201);
      expect(await t.accounts.store.list()).toHaveLength(accountCount);
    });
  });

  describe("who may manage whom", () => {
    it("a kid may call none of the routes", async () => {
      const t = await newTeam();
      const add = { method: "POST", path: "/v1/members", body: { displayName: "X", username: "xx", roleIds: [t.kidRole] } };
      for (const call of [add, ...callsOn(t.parentA, t.kidRole)]) {
        await expectError(await t.call(t.kid, call), 403);
      }
    });

    it("refuses to add or assign a role the caller doesn't fully hold", async () => {
      const t = await newTeam();
      const { CREATE_MEMBER_HOUSEHOLD, ASSIGN_ROLE_HOUSEHOLD, CREATE_MESSAGE_SELF, READ_CALENDAR_HOUSEHOLD } = PERMISSIONS;
      // Holds everything the kid role has, and nothing of the parent's beyond adding people.
      const helperRole = await t.newRole("helper", [
        CREATE_MEMBER_HOUSEHOLD,
        ASSIGN_ROLE_HOUSEHOLD,
        CREATE_MESSAGE_SELF,
        READ_CALENDAR_HOUSEHOLD,
      ]);
      const helper = await t.person("Helper", [helperRole]);

      const body = { displayName: "Kid 2", username: "kid-2", roleIds: [t.kidRole, t.parentRole] };
      await expectError(await t.call(helper, { method: "POST", path: "/v1/members", body }), 403, NOT_HELD);
      const roles = { method: "PUT", path: `/v1/members/${t.kid}/roles` };
      await expectError(await t.call(helper, { ...roles, body: { roleIds: [t.parentRole] } }), 403, NOT_HELD);
      expect(await t.listed()).toHaveLength(4);

      const changed = await expectMember(await t.call(helper, { ...roles, body: { roleIds: [t.kidRole, helperRole] } }));
      expect(changed.roles.map((r) => r.name)).toEqual(["helper", "kid"]);
    });

    it.each(["DELETE", "PUT roles", "POST password"])("refuses %s on yourself", async (name) => {
      const t = await newTeam();
      // An id in capitals is the same person.
      for (const id of [t.parentA, t.parentA.toUpperCase()]) {
        const call = {
          DELETE: { method: "DELETE", path: `/v1/members/${id}` },
          "PUT roles": { method: "PUT", path: `/v1/members/${id}/roles`, body: { roleIds: [t.parentRole] } },
          "POST password": { method: "POST", path: `/v1/members/${id}/password` },
        }[name]!;
        await expectError(await t.call(t.parentA, call), 403, SELF);
      }
      expect((await t.listedPerson(t.parentA))?.removedAt).toBeNull();
    });

    it("lets you change your own name and username", async () => {
      const t = await newTeam();
      const path = `/v1/members/${t.parentA}`;
      await expectMember(await t.call(t.parentA, { method: "PATCH", path, body: { displayName: "Parent One" } }));
      const me = await expectMember(await t.call(t.parentA, { method: "PUT", path: `${path}/username`, body: { username: "Parent-One" } }));
      expect(me).toMatchObject({ displayName: "Parent One", account: { username: "parent-one" } });
      expect(await t.listedPerson(t.parentA)).toEqual(me);
    });

    it("refuses every action on someone who holds more", async () => {
      const t = await newTeam();
      const helper = await t.person("Helper", [await t.newRole("helper", [PERMISSIONS.UPDATE_MEMBER_HOUSEHOLD])]);
      const allButOne = Object.values(PERMISSIONS).filter((p) => p !== PERMISSIONS.CREATE_AUTOMATION_HOUSEHOLD);
      const manager = await t.person("Manager", [await t.newRole("manager", allButOne)]);
      const before = await t.listedPerson(t.parentB);
      const setPassword = vi.spyOn(t.accounts.store, "setPermanentPassword");

      for (const call of callsOn(t.parentB, t.kidRole)) {
        await expectError(await t.call(helper, call), 403);
        await expectError(await t.call(manager, call), 403, HOLDS_MORE);
      }
      await expectError(await t.call(helper, { method: "POST", path: `/v1/members/${t.parentB}/password` }), 403, HOLDS_MORE);
      expect(setPassword).not.toHaveBeenCalled();
      expect(await t.listedPerson(t.parentB)).toEqual(before);
    });

    it("404 for a person in another household, for an unknown id and for a malformed id", async () => {
      const t = await newTeam();
      const other = await newTeam();
      for (const id of [other.kid, randomUUID(), "not-a-uuid"]) {
        for (const call of callsOn(id, t.kidRole)) {
          await expectError(await t.call(t.parentA, call), 404, NO_SUCH_PERSON);
        }
      }
      expect(await other.listedPerson(other.kid)).toMatchObject({ displayName: "Kid 1", removedAt: null });
    });

    it("checks the caller again inside the write: 401 once removed, 403 once the permission is gone", async () => {
      const t = await newTeam();
      const asLoadedBefore = await loadCaller(prisma, { memberId: t.parentB, clientId: null });

      await prisma.memberRole.deleteMany({ where: { memberId: t.parentB } });
      await expect(removeMember(t.deps, asLoadedBefore, t.kid)).rejects.toMatchObject({ code: "FORBIDDEN" });
      await expect(resetMemberPassword(t.deps, asLoadedBefore, t.kid)).rejects.toMatchObject({ code: "FORBIDDEN" });
      await prisma.member.update({ where: { id: t.parentB }, data: { removedAt: new Date() } });
      await expect(assignRoles(t.deps, asLoadedBefore, t.kid, [t.parentRole])).rejects.toMatchObject({ code: "UNAUTHENTICATED" });

      expect(await t.listedPerson(t.kid)).toMatchObject({ removedAt: null, roles: [{ name: "kid" }] });
    });
  });

  describe("changing", () => {
    it("renames, and refuses a name in use", async () => {
      const t = await newTeam();
      const rename = (displayName: string) => ({ method: "PATCH", path: `/v1/members/${t.kid}`, body: { displayName } });
      const renamed = await expectMember(await t.call(t.parentA, rename("Kid One")));
      expect(renamed).toMatchObject({ displayName: "Kid One", account: { username: "kid-1" } });
      expect(await t.listedPerson(t.kid)).toEqual(renamed);
      await expectMember(await t.call(t.parentA, rename("Kid One"))); // their own name is not a clash
      await expectError(await t.call(t.parentA, rename("Parent B")), 409, /name/);
    });

    it("refuses to rename someone to a removed person's name, naming Restore", async () => {
      const t = await newTeam();
      await expectMember(await t.call(t.parentA, { method: "DELETE", path: `/v1/members/${t.parentB}` }));
      const rename = { method: "PATCH", path: `/v1/members/${t.kid}`, body: { displayName: "Parent B" } };
      await expectError(await t.call(t.parentA, rename), 409, "A removed person has that name. Restore them, or use another name.");
      expect((await t.listedPerson(t.kid))?.displayName).toBe("Kid 1");
    });

    it("changes a username, refusing a taken one and a person with no sign-in", async () => {
      const t = await newTeam();
      const change = (id: string, username: string) => ({ method: "PUT", path: `/v1/members/${id}/username`, body: { username } });
      const changed = await expectMember(await t.call(t.parentA, change(t.kid, "kid-one")));
      expect(await t.listedPerson(t.kid)).toEqual(changed);
      expect(changed.account).toEqual({ username: "kid-one" });
      await expectError(await t.call(t.parentA, change(t.kid, "parent-b")), 409);
      await expectError(await t.call(t.parentA, change(await t.person("Kid 2", [t.kidRole]), "kid-2")), 404);
    });

    it("replaces roles, checking only the ones being added", async () => {
      const t = await newTeam();
      const readerRole = await t.newRole("reader", [PERMISSIONS.READ_MEMBER_HOUSEHOLD]);
      const roles = { method: "PUT", path: `/v1/members/${t.kid}/roles` };
      const changed = await expectMember(await t.call(t.parentA, { ...roles, body: { roleIds: [readerRole] } }));
      expect(changed.roles.map((r) => r.name)).toEqual(["reader"]);
      expect(await t.listedPerson(t.kid)).toEqual(changed);
      expect(await t.listed(t.kid)).toHaveLength(3); // applies on their next request
    });

    it("resets a password: returned once, with their sessions ended", async () => {
      const t = await newTeam();
      const setPassword = vi.spyOn(t.accounts.store, "setPermanentPassword");
      const signOut = vi.spyOn(t.accounts.store, "signOutEverywhere");
      const reset = await expectCredentials(await t.call(t.parentA, { method: "POST", path: `/v1/members/${t.kid}/password` }), 200);
      expect(reset.username).toBe("kid-1");
      expect(setPassword).toHaveBeenCalledExactlyOnceWith(await t.cognitoName(t.kid), reset.password);
      expect(signOut).toHaveBeenCalledExactlyOnceWith(await t.cognitoName(t.kid));
      expect(await t.listedPerson(t.kid)).toEqual(reset.member);
    });

    it("never logs a password", async () => {
      const t = await newTeam();
      const logged: string[] = [];
      for (const method of ["log", "info", "warn", "error", "debug"] as const) {
        vi.spyOn(console, method).mockImplementation((...args) => void logged.push(inspect(args, { depth: 10, showHidden: true })));
      }
      const passwords: string[] = [];
      const generate = t.accounts.generatePassword;
      t.accounts.generatePassword = () => {
        passwords.push(generate());
        return passwords.at(-1)!;
      };
      const body = { displayName: "Kid 2", username: "kid-2", roleIds: [t.kidRole] };
      const { member } = await expectCredentials(await t.call(t.parentA, { method: "POST", path: "/v1/members", body }), 201);
      const reset = { method: "POST", path: `/v1/members/${member.id}/password` };
      await expectCredentials(await t.call(t.parentA, reset), 200);
      // The new password is already set when this fails.
      vi.spyOn(t.accounts.store, "signOutEverywhere").mockRejectedValueOnce(new Error("Cognito is down"));
      const failed = await (await t.call(t.parentA, reset)).text();

      expect(passwords).toHaveLength(3);
      expect(logged).toHaveLength(1); // the failure is logged, without the password
      for (const password of passwords) expect(logged.join("\n") + failed).not.toContain(password);
    });
  });

  describe("connected apps", () => {
    it("a password reset disconnects the person's apps and no one else's", async () => {
      const t = await newTeam();
      await t.connect(t.kid);
      await t.connect(t.parentB);
      expect(await t.connected(t.kid)).toBe(true);

      await expectCredentials(await t.call(t.parentA, { method: "POST", path: `/v1/members/${t.kid}/password` }), 200);

      expect(await t.connected(t.kid)).toBe(false);
      expect(await t.grantRows(t.kid)).toBe(0);
      expect(await t.connected(t.parentB)).toBe(true);
    });

    it("a password reset whose Cognito step fails has still disconnected them", async () => {
      const t = await newTeam();
      vi.spyOn(console, "error").mockImplementation(() => {});
      await t.connect(t.kid);
      vi.spyOn(t.accounts.store, "setPermanentPassword").mockRejectedValueOnce(new Error("Cognito is down"));

      await expectError(await t.call(t.parentA, { method: "POST", path: `/v1/members/${t.kid}/password` }), 500);

      expect(await t.grantRows(t.kid)).toBe(0);
    });

    it("a refused reset or removal leaves the apps connected", async () => {
      const t = await newTeam();
      await t.connect(t.parentA);
      await t.connect(t.parentB);

      // Yourself, and a person who holds permissions the caller does not.
      await expectError(await t.call(t.parentA, { method: "POST", path: `/v1/members/${t.parentA}/password` }), 403, SELF);
      await expectError(await t.call(t.kid, { method: "DELETE", path: `/v1/members/${t.parentB}` }), 403);

      expect(await t.connected(t.parentA)).toBe(true);
      expect(await t.connected(t.parentB)).toBe(true);
    });

    it("removing a person deletes their grants, and restoring them does not bring the apps back", async () => {
      const t = await newTeam();
      await t.connect(t.kid);
      await t.connect(t.parentB);

      await expectMember(await t.call(t.parentA, { method: "DELETE", path: `/v1/members/${t.kid}` }));
      expect(await t.grantRows(t.kid)).toBe(0); // `findGrant` is null for a removed person whatever the rows hold
      expect(await t.grantRows(t.parentB)).toBe(1);

      await expectMember(await t.call(t.parentA, { method: "POST", path: `/v1/members/${t.kid}/restore` }));
      expect(await t.connected(t.kid)).toBe(false);
      expect(await t.connected(t.parentB)).toBe(true);
    });

    it("removing someone again still disconnects their apps", async () => {
      const t = await newTeam();
      const remove = { method: "DELETE", path: `/v1/members/${t.kid}` };
      await expectMember(await t.call(t.parentA, remove));
      await t.connect(t.kid); // a grant row that appeared after the first removal
      expect(await t.grantRows(t.kid)).toBe(1);

      await expectMember(await t.call(t.parentA, remove));

      expect(await t.grantRows(t.kid)).toBe(0);
    });

    it("a removal whose Cognito step fails has still disconnected them", async () => {
      const t = await newTeam();
      vi.spyOn(console, "error").mockImplementation(() => {});
      await t.connect(t.kid);
      vi.spyOn(t.accounts.store, "disable").mockRejectedValueOnce(new Error("Cognito is down"));

      await expectError(await t.call(t.parentA, { method: "DELETE", path: `/v1/members/${t.kid}` }), 500);

      expect(await t.grantRows(t.kid)).toBe(0);
    });
  });

  describe("removing and restoring", () => {
    it("a removed person gets 401 on their next request, even if disabling Cognito fails", async () => {
      const t = await newTeam();
      vi.spyOn(console, "error").mockImplementation(() => {});
      const disable = vi.spyOn(t.accounts.store, "disable").mockRejectedValueOnce(new Error("Cognito is down"));
      const signOut = vi.spyOn(t.accounts.store, "signOutEverywhere");
      const remove = { method: "DELETE", path: `/v1/members/${t.parentB}` };

      await expectError(await t.call(t.parentA, remove), 500);
      const removedAt = (await t.listedPerson(t.parentB))?.removedAt;
      expect(removedAt).not.toBeNull();
      await expectError(await t.call(t.parentB, { method: "GET", path: "/v1/me" }), 401);
      expect(signOut).not.toHaveBeenCalled();

      const removed = await expectMember(await t.call(t.parentA, remove));
      expect(removed.removedAt).toBe(removedAt);
      expect(await t.listedPerson(t.parentB)).toEqual(removed);
      expect(disable).toHaveBeenCalledTimes(2);
      expect(disable).toHaveBeenLastCalledWith(await t.cognitoName(t.parentB));
      expect(signOut).toHaveBeenCalledExactlyOnceWith(await t.cognitoName(t.parentB));
    });

    it("restore enables the account and lets them back in", async () => {
      const t = await newTeam();
      const enable = vi.spyOn(t.accounts.store, "enable");
      const restore = { method: "POST", path: `/v1/members/${t.parentB}/restore` };

      // Not removed: nothing to do.
      await expectMember(await t.call(t.parentA, restore));
      expect(enable).not.toHaveBeenCalled();

      await expectMember(await t.call(t.parentA, { method: "DELETE", path: `/v1/members/${t.parentB}` }));
      const restored = await expectMember(await t.call(t.parentA, restore));
      expect(restored.removedAt).toBeNull();
      expect(await t.listedPerson(t.parentB)).toEqual(restored);
      expect(enable).toHaveBeenCalledExactlyOnceWith(await t.cognitoName(t.parentB));
      expect((await t.call(t.parentB, { method: "GET", path: "/v1/me" })).status).toBe(200);
    });

    it("a restore whose Cognito step fails leaves the person removed, and can be repeated", async () => {
      const t = await newTeam();
      vi.spyOn(console, "error").mockImplementation(() => {});
      await expectMember(await t.call(t.parentA, { method: "DELETE", path: `/v1/members/${t.kid}` }));
      vi.spyOn(t.accounts.store, "enable").mockRejectedValueOnce(new Error("Cognito is down"));
      const restore = { method: "POST", path: `/v1/members/${t.kid}/restore` };
      await expectError(await t.call(t.parentA, restore), 500);
      expect((await t.listedPerson(t.kid))?.removedAt).not.toBeNull();
      expect((await expectMember(await t.call(t.parentA, restore))).removedAt).toBeNull();
    });

    it("a caller removed while restoring does not bring the person back", async () => {
      const t = await newTeam();
      const caller = await loadCaller(prisma, { memberId: t.parentA, clientId: null });
      await prisma.member.update({ where: { id: t.kid }, data: { removedAt: new Date() } });
      // The caller loses access between the first check and the write.
      vi.spyOn(t.accounts.store, "enable").mockImplementationOnce(async () => {
        await prisma.member.update({ where: { id: t.parentA }, data: { removedAt: new Date() } });
      });
      await expect(restoreMember(t.deps, caller, t.kid)).rejects.toMatchObject({ code: "UNAUTHENTICATED" });
      expect((await findMember(prisma, t.kid))?.removedAt).not.toBeNull();
    });

    it("409 for rename, username, roles, password or account on a removed person", async () => {
      const t = await newTeam();
      await expectMember(await t.call(t.parentA, { method: "DELETE", path: `/v1/members/${t.kid}` }));
      const before = await t.listedPerson(t.kid);
      const calls = callsOn(t.kid, t.parentRole).filter((c) => c.method !== "DELETE" && !c.path.endsWith("/restore"));
      expect(calls).toHaveLength(5);
      for (const call of calls) await expectError(await t.call(t.parentA, call), 409, /removed/);
      expect(await t.listedPerson(t.kid)).toEqual(before);
    });

    it("two parents removing each other at once: exactly one succeeds", async () => {
      // Hold each request's first write until both have made their checks, so the two transactions always overlap.
      let waiting = 0;
      let release!: () => void;
      const bothChecked = new Promise<void>((resolve) => (release = resolve));
      const overlapping = prisma.$extends({
        query: {
          member: {
            async update({ args, query }) {
              waiting += 1;
              if (waiting === 2) release();
              await bothChecked;
              return query(args);
            },
          },
        },
      }) as unknown as PrismaClient;
      const t = await newTeam(overlapping);
      const disable = vi.spyOn(t.accounts.store, "disable");

      const [byA, byB] = await Promise.all([
        t.call(t.parentA, { method: "DELETE", path: `/v1/members/${t.parentB}` }),
        t.call(t.parentB, { method: "DELETE", path: `/v1/members/${t.parentA}` }),
      ]);

      expect(waiting).toBeGreaterThanOrEqual(2); // they did overlap
      const statuses = [byA!.status, byB!.status].sort();
      expect(statuses[0]).toBe(200);
      expect([401, 403]).toContain(statuses[1]);
      const loser = byA!.status === 200 ? t.parentB : t.parentA;
      const left = await prisma.member.findMany({ where: { id: { in: [t.parentA, t.parentB] }, removedAt: null } });
      expect(left.map((m) => m.id)).toEqual([loser === t.parentA ? t.parentB : t.parentA]);
      expect(disable).toHaveBeenCalledExactlyOnceWith(await t.cognitoName(loser));
    });
  });
});
