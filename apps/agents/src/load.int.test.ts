import { HOUSE_AGENT, HOUSE_AGENT_CONFIG, PLACEHOLDER_HOUSEHOLD, PLACEHOLDER_MEMBERS } from "@maple/schema";
import { createPrismaClient, ensureStarterRoles, upsertAgent, upsertMember } from "@maple/prisma";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AgentDefinitionError, AgentNotFoundError, listAgents, loadAgent, principalNames } from "./load.js";

describe.skipIf(!process.env.DATABASE_URL)("loading agents (local Postgres)", () => {
  const prisma = createPrismaClient();
  const principalIds: string[] = [];

  /** A bare agent row (principal, agent, owners) with its own id, optionally with a version of the given config. */
  async function rawAgent(config?: unknown): Promise<string> {
    const [row] = await prisma.$queryRaw<[{ id: string }]>`SELECT uuidv7()::text AS id`;
    const id = row.id;
    principalIds.push(id);
    const householdId = PLACEHOLDER_HOUSEHOLD.id;
    await prisma.principal.create({ data: { id, kind: "agent", householdId } });
    await prisma.agent.create({
      data: { id, householdId, handle: `test-${id.slice(-8)}`, displayName: "Raw test agent", permissions: [] },
    });
    await prisma.agentOwner.createMany({ data: HOUSE_AGENT.ownerIds.map((ownerId) => ({ agentId: id, ownerId })) });
    if (config !== undefined) {
      await prisma.agentVersion.create({ data: { agentId: id, version: 1, config: config as object } });
    }
    return id;
  }

  beforeAll(async () => {
    await prisma.household.upsert({ where: { id: PLACEHOLDER_HOUSEHOLD.id }, create: PLACEHOLDER_HOUSEHOLD, update: {} });
    await ensureStarterRoles(prisma, PLACEHOLDER_HOUSEHOLD.id);
    for (const member of PLACEHOLDER_MEMBERS) await upsertMember(prisma, member);
    await upsertAgent(prisma, HOUSE_AGENT, HOUSE_AGENT_CONFIG);
  });

  afterAll(async () => {
    const where = { in: principalIds };
    await prisma.agentVersion.deleteMany({ where: { agentId: where } });
    await prisma.agentOwner.deleteMany({ where: { agentId: where } });
    await prisma.agent.deleteMany({ where: { id: where } });
    await prisma.principal.deleteMany({ where: { id: where } });
    await prisma.$disconnect();
  });

  it("loads the house agent with its latest version", async () => {
    const loaded = await loadAgent(prisma, HOUSE_AGENT.id);
    expect(loaded.agent).toEqual(HOUSE_AGENT);
    expect(loaded.config).toEqual(HOUSE_AGENT_CONFIG);
    expect(loaded.version).toBeGreaterThanOrEqual(1);
    expect(loaded.versionId).toEqual(expect.any(String));
  });

  it("throws AgentNotFoundError for an unknown id", async () => {
    await expect(loadAgent(prisma, "00000000-0000-7000-8000-000000000000")).rejects.toBeInstanceOf(AgentNotFoundError);
  });

  it("throws AgentDefinitionError for an agent with no version", async () => {
    await expect(loadAgent(prisma, await rawAgent())).rejects.toBeInstanceOf(AgentDefinitionError);
  });

  it("throws AgentDefinitionError for a config that does not parse", async () => {
    await expect(loadAgent(prisma, await rawAgent({}))).rejects.toBeInstanceOf(AgentDefinitionError);
  });

  it("lists the household's agents", async () => {
    const agents = await listAgents(prisma, PLACEHOLDER_HOUSEHOLD.id);
    expect(agents).toContainEqual({ id: HOUSE_AGENT.id, handle: "maple", displayName: "Maple" });
    const names = agents.map((a) => a.displayName);
    expect(names).toEqual([...names].sort());
  });

  it("names members and agents", async () => {
    const [member] = PLACEHOLDER_MEMBERS;
    if (!member) throw new Error("no placeholder members");
    const names = await principalNames(prisma, [member.id, HOUSE_AGENT.id]);
    expect(names.get(member.id)).toEqual({ name: member.displayName, kind: "member" });
    expect(names.get(HOUSE_AGENT.id)).toEqual({ name: "Maple", kind: "agent" });
  });
});
