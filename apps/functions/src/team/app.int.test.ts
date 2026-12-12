import { randomUUID } from "node:crypto";
import { memoryAccountStore, memoryLinkStore, setUpAccount, type Accounts } from "@maple/identity/aws";
import { createMember, createPrismaClient, ensureStarterRoles } from "@maple/prisma";
import { ApiErrorBodySchema, MeSchema, PERMISSIONS, TeamMemberSchema } from "@maple/schema";
import type { Context } from "hono";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";
import { createTeamApp, TEAM_ROUTES } from "./app.js";

// The tests send the caller's id in a header of their own, standing in for the verified token.
const memberIdOf = (c: Context) => c.req.header("x-test-member") ?? null;

describe.skipIf(!process.env.DATABASE_URL)("the team API (local Postgres)", () => {
  const prisma = createPrismaClient();
  const accounts: Accounts = { store: memoryAccountStore(), links: memoryLinkStore(), generatePassword: () => "Pw-for-tests-1" };
  const app = createTeamApp({ prisma, accounts, memberIdOf });
  const householdIds: string[] = [];

  let householdId: string;
  let parentId: string;
  let kidId: string;
  let strandedId: string;
  let removedId: string;
  let otherHouseholdMemberId: string;
  let parentRoleId: string;
  let kidRoleId: string;

  async function newHousehold(): Promise<string> {
    const household = await prisma.household.create({ data: { name: `Test household ${randomUUID()}` } });
    householdIds.push(household.id);
    await ensureStarterRoles(prisma, household.id);
    return household.id;
  }

  const roleIdOf = async (hid: string, name: string) =>
    (await prisma.role.findUniqueOrThrow({ where: { householdId_name: { householdId: hid, name } } })).id;

  const get = (path: string, memberId?: string) =>
    app.request(path, { headers: memberId ? { "x-test-member": memberId } : {} });

  beforeAll(async () => {
    householdId = await newHousehold();
    parentRoleId = await roleIdOf(householdId, "parent");
    kidRoleId = await roleIdOf(householdId, "kid");
    const add = async (displayName: string, roleId: string) =>
      (await createMember(prisma, { householdId, displayName, roleIds: [roleId] })).id;

    parentId = await add("Parent A", parentRoleId);
    kidId = await add("Kid A", kidRoleId);
    await add("Kid B", kidRoleId);
    strandedId = await add("Kid C", kidRoleId);
    removedId = await add("Former Member", kidRoleId);
    await prisma.member.update({ where: { id: removedId }, data: { removedAt: new Date("2026-01-02T03:04:05Z") } });

    await setUpAccount(accounts, { memberId: parentId, username: "parent-a" });
    await setUpAccount(accounts, { memberId: kidId, username: "kid-a" });
    // A link whose account the user pool no longer has.
    await accounts.links.createLink(randomUUID(), strandedId);

    const otherId = await newHousehold();
    otherHouseholdMemberId = (
      await createMember(prisma, { householdId: otherId, displayName: "Someone Else", roleIds: [await roleIdOf(otherId, "kid")] })
    ).id;
  });

  afterAll(async () => {
    const where = { householdId: { in: householdIds } };
    await prisma.memberRole.deleteMany({ where: { member: where } });
    await prisma.member.deleteMany({ where });
    await prisma.principal.deleteMany({ where });
    await prisma.role.deleteMany({ where });
    await prisma.household.deleteMany({ where: { id: { in: householdIds } } });
    await prisma.$disconnect();
  });

  it("401 with no member id, an unknown one, a malformed one, and a removed member", async () => {
    for (const id of [undefined, randomUUID(), "not-a-uuid", removedId]) {
      const res = await get("/v1/me", id);
      expect(res.status, String(id)).toBe(401);
      expect(ApiErrorBodySchema.parse(await res.json()).error.code).toBe("UNAUTHENTICATED");
    }
  });

  it("GET /v1/me returns the union of permissions from the database", async () => {
    const res = await get("/v1/me", parentId);
    expect(res.status).toBe(200);
    const me = MeSchema.parse(await res.json());
    expect(me).toMatchObject({ memberId: parentId, householdId, displayName: "Parent A", roleNames: ["parent"] });
    expect([...me.permissions].sort()).toEqual(Object.values(PERMISSIONS).sort());
  });

  it("a role change applies on the next request", async () => {
    // Its own household, so the list test above and below sees only its own people.
    const ownHousehold = await newHousehold();
    const own = { kid: await roleIdOf(ownHousehold, "kid"), parent: await roleIdOf(ownHousehold, "parent") };
    const id = (await createMember(prisma, { householdId: ownHousehold, displayName: "Growing Up", roleIds: [own.kid] })).id;
    expect((await get("/v1/members", id)).status).toBe(403);

    await prisma.memberRole.deleteMany({ where: { memberId: id } });
    await prisma.memberRole.create({ data: { memberId: id, roleId: own.parent } });

    expect((await get("/v1/members", id)).status).toBe(200);
  });

  it("GET /v1/members: 403 for a kid, 200 for a parent", async () => {
    const forbidden = await get("/v1/members", kidId);
    expect(forbidden.status).toBe(403);
    expect(ApiErrorBodySchema.parse(await forbidden.json()).error.code).toBe("FORBIDDEN");
    expect((await get("/v1/members", parentId)).status).toBe(200);
  });

  it("lists only the caller's household, with account null when there is no sign-in", async () => {
    const res = await get("/v1/members", parentId);
    const text = await res.text();
    const team = z.array(TeamMemberSchema).parse(JSON.parse(text));

    expect(team.map((m) => m.id)).not.toContain(otherHouseholdMemberId);
    const byName = Object.fromEntries(team.map((m) => [m.displayName, m]));
    expect(Object.keys(byName).sort()).toEqual(["Former Member", "Kid A", "Kid B", "Kid C", "Parent A"]);
    expect(byName["Parent A"]).toMatchObject({ account: { username: "parent-a" }, removedAt: null });
    expect(byName["Parent A"]?.roles.map((r) => r.name)).toEqual(["parent"]);
    expect(byName["Kid B"]?.account).toBeNull();
    expect(byName["Kid C"]?.account).toEqual({ username: null });
    expect(byName["Former Member"]?.removedAt).toBe("2026-01-02T03:04:05.000Z");

    // No provider id ever leaves the API.
    for (const memberId of [parentId, kidId]) {
      const link = await accounts.links.findLinkByMember(memberId);
      expect(text).not.toContain(link!.providerUserId);
    }
  });

  it("GET /v1/roles returns parent and kid", async () => {
    const res = await get("/v1/roles", parentId);
    expect(res.status).toBe(200);
    const roles = (await res.json()) as { name: string }[];
    expect(roles.map((r) => r.name)).toEqual(["kid", "parent"]);
    expect((await get("/v1/roles", kidId)).status).toBe(403);
  });

  it("an unknown path is 404 in our error shape", async () => {
    for (const path of ["/v1/nothing", "/elsewhere"]) {
      const res = await get(path, parentId);
      expect(res.status).toBe(404);
      expect(ApiErrorBodySchema.parse(await res.json()).error.code).toBe("NOT_FOUND");
    }
  });

  it("every route declares a permission or signedInOnly", () => {
    // A route and its guard share a method and path, so dedupe.
    const registered = app.routes.filter((r) => r.method !== "ALL").map((r) => `${r.method} ${r.path}`);
    expect([...new Set(registered)].sort()).toEqual(TEAM_ROUTES.map((r) => `${r.method} ${r.path}`).sort());
    // The only "ALL" entry is the withCaller middleware; an app.all(...) route would show up here.
    expect(app.routes.filter((r) => r.method === "ALL").map((r) => r.path)).toEqual(["/v1/*"]);
    for (const route of TEAM_ROUTES) {
      expect(route.guard === "signed-in" || route.guard.length > 0, route.path).toBe(true);
    }
  });
});
