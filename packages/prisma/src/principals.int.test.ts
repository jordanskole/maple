import { HOUSE_AGENT, HOUSE_AGENT_CONFIG, PLACEHOLDER_HOUSEHOLD, type Agent } from "@maple/schema";
import { afterAll, describe, expect, it } from "vitest";
import { createPrismaClient } from "./index.js";
import { createMember, upsertAgent } from "./principals.js";

describe.skipIf(!process.env.DATABASE_URL)("principals (local Postgres)", () => {
  const prisma = createPrismaClient();
  const principalIds: string[] = [];

  /** A copy of the house agent with its own id and handle, so the seeded one is left alone. */
  async function testAgent(overrides: Partial<Agent> = {}): Promise<Agent> {
    const [row] = await prisma.$queryRaw<[{ id: string }]>`SELECT uuidv7()::text AS id`;
    const id = row.id;
    principalIds.push(id);
    return { ...HOUSE_AGENT, id, handle: `test-${id.slice(-8)}`, ...overrides };
  }

  afterAll(async () => {
    const where = { in: principalIds };
    await prisma.agentVersion.deleteMany({ where: { agentId: where } });
    await prisma.agentOwner.deleteMany({ where: { agentId: where } });
    await prisma.agent.deleteMany({ where: { id: where } });
    await prisma.member.deleteMany({ where: { id: where } });
    await prisma.principal.deleteMany({ where: { id: where } });
    await prisma.$disconnect();
  });

  it("createMember makes a principal of kind member with the member's id", async () => {
    const { id } = await createMember(prisma, {
      householdId: PLACEHOLDER_HOUSEHOLD.id,
      displayName: `Test member ${Date.now()}`,
      role: "kid",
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
});
