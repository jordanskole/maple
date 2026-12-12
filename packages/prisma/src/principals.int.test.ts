import { HOUSE_AGENT, HOUSE_AGENT_CONFIG, PLACEHOLDER_HOUSEHOLD, PLACEHOLDER_MEMBERS, type Agent } from "@maple/schema";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPrismaClient } from "./index.js";
import { createMember, ensureStarterRoles } from "./members.js";
import { upsertAgent, upsertMember } from "./principals.js";

describe.skipIf(!process.env.DATABASE_URL)("principals (local Postgres)", () => {
  const prisma = createPrismaClient();
  const principalIds: string[] = [];
  const householdIds: string[] = [];

  /** A copy of the house agent with its own id and handle, so the seeded one is left alone. */
  async function testAgent(overrides: Partial<Agent> = {}): Promise<Agent> {
    const [row] = await prisma.$queryRaw<[{ id: string }]>`SELECT uuidv7()::text AS id`;
    const id = row.id;
    principalIds.push(id);
    return { ...HOUSE_AGENT, id, handle: `test-${id.slice(-8)}`, ...overrides };
  }

  /** A parent in a household of their own; returns the new member's id. */
  async function parentInNewHousehold(): Promise<string> {
    const household = await prisma.household.create({ data: { name: `Test household ${Date.now()}` } });
    householdIds.push(household.id);
    await ensureStarterRoles(prisma, household.id);
    const parentRole = await prisma.role.findUniqueOrThrow({ where: { householdId_name: { householdId: household.id, name: "parent" } } });
    const { id } = await createMember(prisma, { householdId: household.id, displayName: "Other parent", roleIds: [parentRole.id] });
    principalIds.push(id);
    return id;
  }

  beforeAll(async () => {
    await prisma.household.upsert({ where: { id: PLACEHOLDER_HOUSEHOLD.id }, create: PLACEHOLDER_HOUSEHOLD, update: {} });
    await ensureStarterRoles(prisma, PLACEHOLDER_HOUSEHOLD.id);
    for (const member of PLACEHOLDER_MEMBERS) await upsertMember(prisma, member);
  });

  afterAll(async () => {
    const where = { in: principalIds };
    await prisma.agentVersion.deleteMany({ where: { agentId: where } });
    await prisma.agentOwner.deleteMany({ where: { agentId: where } });
    await prisma.agent.deleteMany({ where: { id: where } });
    await prisma.memberRole.deleteMany({ where: { memberId: where } });
    await prisma.member.deleteMany({ where: { id: where } });
    await prisma.principal.deleteMany({ where: { id: where } });
    await prisma.role.deleteMany({ where: { householdId: { in: householdIds } } });
    await prisma.household.deleteMany({ where: { id: { in: householdIds } } });
    await prisma.$disconnect();
  });

  it("createMember makes a principal of kind member with the member's id", async () => {
    const kid = await prisma.role.findUniqueOrThrow({
      where: { householdId_name: { householdId: PLACEHOLDER_HOUSEHOLD.id, name: "kid" } },
    });
    const { id } = await createMember(prisma, {
      householdId: PLACEHOLDER_HOUSEHOLD.id,
      displayName: `Test member ${Date.now()}`,
      roleIds: [kid.id],
    });
    principalIds.push(id);

    const principal = await prisma.principal.findUnique({ where: { id }, include: { member: true } });
    expect(principal?.kind).toBe("member");
    expect(principal?.member?.id).toBe(id);
  });

  it("upserting the same agent twice gives one agent, its owner rows and one version", async () => {
    const agent = await testAgent();
    await upsertAgent(prisma, agent, HOUSE_AGENT_CONFIG);
    await upsertAgent(prisma, agent, HOUSE_AGENT_CONFIG);

    const stored = await prisma.agent.findUnique({
      where: { id: agent.id },
      include: { principal: true, owners: true, versions: true },
    });
    expect(stored?.principal.kind).toBe("agent");
    expect(stored?.owners.map((o) => o.ownerId).sort()).toEqual([...HOUSE_AGENT.ownerIds].sort());
    expect(stored?.versions.map((v) => ({ version: v.version, config: v.config }))).toEqual([
      { version: 1, config: HOUSE_AGENT_CONFIG },
    ]);
  });

  it("a changed config adds version 2", async () => {
    const agent = await testAgent();
    await upsertAgent(prisma, agent, HOUSE_AGENT_CONFIG);
    const changed = { ...HOUSE_AGENT_CONFIG, systemPrompt: "You are a test agent." };
    await upsertAgent(prisma, agent, changed);

    const versions = await prisma.agentVersion.findMany({ where: { agentId: agent.id }, orderBy: { version: "asc" } });
    expect(versions.map((v) => ({ version: v.version, config: v.config }))).toEqual([
      { version: 1, config: HOUSE_AGENT_CONFIG },
      { version: 2, config: changed },
    ]);
  });

  it("rejects an agent whose owner is unknown", async () => {
    const agent = await testAgent({ ownerIds: ["01a252f3-0000-7000-8000-000000000000"] });
    await expect(upsertAgent(prisma, agent, HOUSE_AGENT_CONFIG)).rejects.toThrow(/unknown-owner/);
    expect(await prisma.principal.findUnique({ where: { id: agent.id } })).toBeNull();
  });

  it("rejects a permission that is not in the catalog", async () => {
    const agent = await testAgent({ permissions: ["fly:rocket@self"] });
    await expect(upsertAgent(prisma, agent, HOUSE_AGENT_CONFIG)).rejects.toThrow(/fly:rocket@self/);
    expect(await prisma.principal.findUnique({ where: { id: agent.id } })).toBeNull();
  });

  it("rejects duplicate owners before writing anything", async () => {
    const owner = HOUSE_AGENT.ownerIds[0]!;
    const agent = await testAgent({ ownerIds: [owner, owner] });
    await expect(upsertAgent(prisma, agent, HOUSE_AGENT_CONFIG)).rejects.toThrow(/must not repeat an owner/);
    expect(await prisma.principal.findUnique({ where: { id: agent.id } })).toBeNull();
  });

  it("refuses an id that belongs to a member", async () => {
    const parent = PLACEHOLDER_MEMBERS.find((member) => member.starterRole === "parent")!;
    const agent = await testAgent({ id: parent.id });
    await expect(upsertAgent(prisma, agent, HOUSE_AGENT_CONFIG)).rejects.toThrow(/member/);
    expect(await prisma.agent.findUnique({ where: { id: parent.id } })).toBeNull();
  });

  it("refuses an id that belongs to a member of another household", async () => {
    const id = await parentInNewHousehold();

    const agent = await testAgent({ id });
    await expect(upsertAgent(prisma, agent, HOUSE_AGENT_CONFIG)).rejects.toThrow(/member/);
    expect(await prisma.agent.findUnique({ where: { id } })).toBeNull();
  });

  it("upsertMember refuses an id that belongs to an agent or to another household", async () => {
    const agent = await testAgent();
    await upsertAgent(prisma, agent, HOUSE_AGENT_CONFIG);
    const asMember = { ...PLACEHOLDER_MEMBERS[0]!, id: agent.id };
    await expect(upsertMember(prisma, asMember)).rejects.toThrow(/not a member/);
    expect(await prisma.member.findUnique({ where: { id: agent.id } })).toBeNull();

    const id = await parentInNewHousehold();
    await expect(upsertMember(prisma, { ...asMember, id })).rejects.toThrow(/household/);
  });

  it("refuses to move an existing agent to another household", async () => {
    const agent = await testAgent();
    await upsertAgent(prisma, agent, HOUSE_AGENT_CONFIG);
    const ownerId = await parentInNewHousehold();
    const { householdId } = await prisma.principal.findUniqueOrThrow({ where: { id: ownerId } });

    const moved = { ...agent, householdId, ownerIds: [ownerId] };
    await expect(upsertAgent(prisma, moved, HOUSE_AGENT_CONFIG)).rejects.toThrow(/household/);
    const stored = await prisma.agent.findUnique({ where: { id: agent.id }, include: { owners: true } });
    expect(stored?.householdId).toBe(PLACEHOLDER_HOUSEHOLD.id);
    expect(stored?.owners.map((o) => o.ownerId).sort()).toEqual([...HOUSE_AGENT.ownerIds].sort());
  });
});
