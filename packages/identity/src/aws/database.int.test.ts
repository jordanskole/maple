import { randomUUID } from "node:crypto";
import { allowApp, createApp, createMember, createPrismaClient, ensureStarterRoles, removeApp } from "@maple/prisma";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AccountError } from "./accounts.js";
import { loadPrisma, prismaLinkStore } from "./database.js";
import { findMemberBySub, hasGrant, isApp } from "./pre-token-generation.js";

describe.skipIf(!process.env.DATABASE_URL)("identity links (local Postgres)", () => {
  const prisma = createPrismaClient();
  const links = prismaLinkStore(prisma);
  // Chosen here, not read back: Prisma takes an undefined id as "any", so a failed setup would have afterAll delete every row.
  const householdId = randomUUID();
  let roleId: string;

  const newMember = async () => (await createMember(prisma, { householdId, displayName: randomUUID(), roleIds: [roleId] })).id;

  beforeAll(async () => {
    await prisma.household.create({ data: { id: householdId, name: `Test household ${householdId}` } });
    await ensureStarterRoles(prisma, householdId);
    roleId = (await prisma.role.findFirstOrThrow({ where: { householdId, name: "kid" } })).id;
  });

  afterAll(async () => {
    await prisma.appGrant.deleteMany({ where: { app: { householdId } } });
    await prisma.app.deleteMany({ where: { householdId } });
    await prisma.identityLink.deleteMany({ where: { member: { householdId } } });
    await prisma.memberRole.deleteMany({ where: { member: { householdId } } });
    await prisma.member.deleteMany({ where: { householdId } });
    await prisma.principal.deleteMany({ where: { householdId } });
    await prisma.role.deleteMany({ where: { householdId } });
    await prisma.household.deleteMany({ where: { id: householdId } });
    await prisma.$disconnect();
    await (await loadPrisma()).$disconnect();
  });

  it("refuses a second link for a member as has-account, keeping the first", async () => {
    const member = await newMember();
    const [first, second] = [randomUUID(), randomUUID()];
    await links.createLink(first, member);
    await expect(links.createLink(second, member)).rejects.toMatchObject({
      code: "has-account",
      message: "This person already has an account.",
    });
    expect(await links.findLinkByMember(member)).toEqual({ providerUserId: first });
    expect(await links.findLink(second)).toBeNull();
  });

  it("refuses an account linked to someone else, and does not call it has-account", async () => {
    const [owner, other] = [await newMember(), await newMember()];
    const sub = randomUUID();
    await links.createLink(sub, owner);
    const error = await links.createLink(sub, other).catch((e: unknown) => e);
    expect(error).toMatchObject({ code: "P2002" });
    expect(error).not.toBeInstanceOf(AccountError);
    expect(await links.findLink(sub)).toEqual({ memberId: owner });
    expect(await links.findLinkByMember(other)).toBeNull();
  });

  it("findMemberBySub finds a member who holds roles only as rows, so they can sign in", async () => {
    const id = await newMember();
    // The client never returns the legacy column, so read it directly.
    expect(await prisma.$queryRaw`SELECT "role"::text FROM "Member" WHERE "id" = ${id}::uuid`).toEqual([{ role: null }]);
    const sub = randomUUID();
    await links.createLink(sub, id);
    const { displayName } = await prisma.member.findUniqueOrThrow({ where: { id } });
    expect(await findMemberBySub(sub)).toEqual({ id, householdId, displayName, removedAt: null });
    expect(await findMemberBySub(randomUUID())).toBeNull();
  });

  it("findMemberBySub says when a member was removed", async () => {
    const id = await newMember();
    const sub = randomUUID();
    await links.createLink(sub, id);
    const removedAt = new Date();
    await prisma.member.update({ where: { id }, data: { removedAt } });
    expect((await findMemberBySub(sub))?.removedAt).toEqual(removedAt);
  });

  it("isApp and hasGrant: a removed app is still an app, and has no grant", async () => {
    const memberId = await newMember();
    const clientId = `client-${randomUUID()}`;
    expect(await isApp(clientId)).toBe(false);

    const app = await createApp(prisma, {
      householdId,
      name: randomUUID(),
      clientId,
      redirectUrls: ["https://app.example/callback"],
      scopes: ["read:calendar@household"],
      createdById: memberId,
    });
    expect(await isApp(clientId)).toBe(true);
    expect(await hasGrant(clientId, memberId)).toBe(false);

    await allowApp(prisma, { appId: app.id, memberId, scopes: app.scopes });
    expect(await hasGrant(clientId, memberId)).toBe(true);
    expect(await hasGrant(clientId, await newMember())).toBe(false);

    await prisma.$transaction((tx) => removeApp(tx, app.id));
    expect(await isApp(clientId)).toBe(true);
    expect(await hasGrant(clientId, memberId)).toBe(false);
  });
});
