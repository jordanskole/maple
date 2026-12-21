import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPrismaClient } from "./index.js";
import { createMember, ensureStarterRoles } from "./members.js";
import {
  findOwnMailbox,
  listMailboxes,
  markDisconnected,
  markNeedsReconnect,
  otherConnectedWithAddress,
  saveConnectAttempt,
  takeConnectAttempt,
  upsertConnectedMailbox,
} from "./mailboxes.js";

describe.skipIf(!process.env.DATABASE_URL)("mailboxes (local Postgres)", () => {
  const prisma = createPrismaClient();
  const householdIds: string[] = [];
  const stateHashes: string[] = [];

  type Household = { id: string; parentId: string; otherParentId: string };

  async function newHousehold(): Promise<Household> {
    const household = await prisma.household.create({ data: { name: `Test household ${randomUUID()}`, timeZone: "America/Detroit" } });
    householdIds.push(household.id);
    await ensureStarterRoles(prisma, household.id);
    const roles = await prisma.role.findMany({ where: { householdId: household.id } });
    const parentRole = roles.find((role) => role.name === "parent")!.id;
    const parent = await createMember(prisma, { householdId: household.id, displayName: "Parent A", roleIds: [parentRole] });
    const other = await createMember(prisma, { householdId: household.id, displayName: "Parent B", roleIds: [parentRole] });
    return { id: household.id, parentId: parent.id, otherParentId: other.id };
  }

  const stateHash = () => {
    const hash = `hash-${randomUUID()}`;
    stateHashes.push(hash);
    return hash;
  };

  beforeAll(async () => {
    // Fail early when the migration has not been applied.
    await prisma.mailbox.count();
  });

  afterAll(async () => {
    const where = { householdId: { in: householdIds } };
    await prisma.mailboxConnectAttempt.deleteMany({ where: { stateHash: { in: stateHashes } } });
    await prisma.mailbox.deleteMany({ where: { member: where } });
    await prisma.mailboxConnectAttempt.deleteMany({ where: { member: where } });
    await prisma.room.deleteMany({ where });
    await prisma.memberRole.deleteMany({ where: { member: where } });
    await prisma.member.deleteMany({ where });
    await prisma.principal.deleteMany({ where });
    await prisma.role.deleteMany({ where });
    await prisma.household.deleteMany({ where: { id: { in: householdIds } } });
    await prisma.$disconnect();
  });

  it("reconnecting the same address keeps the id and clears disconnected and needs-reconnect", async () => {
    const h = await newHousehold();
    const first = await upsertConnectedMailbox(prisma, { memberId: h.parentId, provider: "gmail", address: "school@example.com" });
    expect(first).toEqual({
      id: expect.any(String),
      memberId: h.parentId,
      provider: "gmail",
      address: "school@example.com",
      connectedAt: expect.any(Date),
      needsReconnect: false,
      disconnectedAt: null,
    });
    await markNeedsReconnect(prisma, first.id);
    await markDisconnected(prisma, first.id);
    const broken = (await listMailboxes(prisma, h.parentId))[0]!;
    expect(broken.needsReconnect).toBe(true);
    expect(broken.disconnectedAt).toBeInstanceOf(Date);

    const again = await upsertConnectedMailbox(prisma, { memberId: h.parentId, provider: "gmail", address: "school@example.com" });
    expect(again.id).toBe(first.id);
    expect(again.disconnectedAt).toBeNull();
    expect(again.needsReconnect).toBe(false);
    expect(again.connectedAt.getTime()).toBeGreaterThanOrEqual(first.connectedAt.getTime());
    expect(await listMailboxes(prisma, h.parentId)).toHaveLength(1);
  });

  it("addresses are stored in lower case, so School@Example.com is the same mailbox", async () => {
    const h = await newHousehold();
    const first = await upsertConnectedMailbox(prisma, { memberId: h.parentId, provider: "gmail", address: "School@Example.com" });
    expect(first.address).toBe("school@example.com");
    const again = await upsertConnectedMailbox(prisma, { memberId: h.parentId, provider: "gmail", address: "school@EXAMPLE.com" });
    expect(again.id).toBe(first.id);
  });

  it("lists every mailbox of a member, disconnected included, by address", async () => {
    const h = await newHousehold();
    const b = await upsertConnectedMailbox(prisma, { memberId: h.parentId, provider: "gmail", address: "b@example.com" });
    await upsertConnectedMailbox(prisma, { memberId: h.parentId, provider: "gmail", address: "a@example.com" });
    await upsertConnectedMailbox(prisma, { memberId: h.otherParentId, provider: "gmail", address: "c@example.com" });
    await markDisconnected(prisma, b.id);
    expect((await listMailboxes(prisma, h.parentId)).map((m) => m.address)).toEqual(["a@example.com", "b@example.com"]);
  });

  it("a member can't find another member's mailbox", async () => {
    const h = await newHousehold();
    const mailbox = await upsertConnectedMailbox(prisma, { memberId: h.parentId, provider: "gmail", address: "school@example.com" });
    expect(await findOwnMailbox(prisma, h.parentId, mailbox.id)).toEqual(mailbox);
    expect(await findOwnMailbox(prisma, h.otherParentId, mailbox.id)).toBeNull();
    expect(await findOwnMailbox(prisma, h.parentId, "not-a-uuid")).toBeNull();
  });

  it("an attempt can be taken once", async () => {
    const h = await newHousehold();
    const hash = stateHash();
    const expiresAt = new Date(Date.now() + 600_000);
    await saveConnectAttempt(prisma, { stateHash: hash, memberId: h.parentId, codeVerifier: "verifier", returnUrl: "https://app.example/connections/gmail", expiresAt });
    const taken = await takeConnectAttempt(prisma, hash);
    expect(taken).toEqual({ memberId: h.parentId, codeVerifier: "verifier", returnUrl: "https://app.example/connections/gmail", expiresAt });
    expect(await takeConnectAttempt(prisma, hash)).toBeNull();
  });

  it("two takes at once get the attempt once", async () => {
    const h = await newHousehold();
    const hash = stateHash();
    await saveConnectAttempt(prisma, { stateHash: hash, memberId: h.parentId, codeVerifier: "v", returnUrl: "https://app.example/x", expiresAt: new Date(Date.now() + 600_000) });
    const results = await Promise.all([takeConnectAttempt(prisma, hash), takeConnectAttempt(prisma, hash)]);
    expect(results.filter((r) => r !== null)).toHaveLength(1);
  });

  it("saving an attempt deletes expired ones", async () => {
    const h = await newHousehold();
    const old = stateHash();
    const fresh = stateHash();
    await prisma.mailboxConnectAttempt.create({
      data: { stateHash: old, memberId: h.parentId, codeVerifier: "v", returnUrl: "https://app.example/x", expiresAt: new Date(Date.now() - 60_000) },
    });
    await saveConnectAttempt(prisma, { stateHash: fresh, memberId: h.parentId, codeVerifier: "v", returnUrl: "https://app.example/x", expiresAt: new Date(Date.now() + 600_000) });
    expect(await prisma.mailboxConnectAttempt.findUnique({ where: { stateHash: old } })).toBeNull();
    expect(await prisma.mailboxConnectAttempt.findUnique({ where: { stateHash: fresh } })).not.toBeNull();
  });

  it("otherConnectedWithAddress ignores disconnected rows and the row itself", async () => {
    const h1 = await newHousehold();
    const h2 = await newHousehold();
    const address = `shared-${randomUUID()}@example.com`;
    const mine = await upsertConnectedMailbox(prisma, { memberId: h1.parentId, provider: "gmail", address });
    expect(await otherConnectedWithAddress(prisma, { id: mine.id, provider: "gmail", address })).toBe(false);
    const theirs = await upsertConnectedMailbox(prisma, { memberId: h2.parentId, provider: "gmail", address });
    expect(await otherConnectedWithAddress(prisma, { id: mine.id, provider: "gmail", address })).toBe(true);
    await markDisconnected(prisma, theirs.id);
    expect(await otherConnectedWithAddress(prisma, { id: mine.id, provider: "gmail", address })).toBe(false);
  });
});
