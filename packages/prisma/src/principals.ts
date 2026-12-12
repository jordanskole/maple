import { isDeepStrictEqual } from "node:util";
import {
  AgentConfigSchema,
  AgentSchema,
  MemberSchema,
  PERMISSIONS,
  validateOwnership,
  type Agent,
  type AgentConfig,
  type Member,
  type OwnerLookup,
  type StarterRoleName,
} from "@maple/schema";
import type { Prisma, PrismaClient } from "./generated/client.js";
import { serializable } from "./transactions.js";

const CATALOG: ReadonlySet<string> = new Set(Object.values(PERMISSIONS));

/**
 * Insert or update a member with a fixed id (fixtures), and its principal. A member with no roles
 * gets the starter role named by the fixture's `starterRole` (run `ensureStarterRoles` first); one that
 * already has roles keeps them. Safe to run repeatedly.
 */
export async function upsertMember(prisma: PrismaClient, member: Member & { starterRole: StarterRoleName }): Promise<void> {
  const { id, householdId, displayName } = MemberSchema.parse(member);
  const { starterRole } = member;
  const existing = await prisma.principal.findUnique({ where: { id }, select: { kind: true, householdId: true } });
  if (existing && existing.kind !== "member") throw new Error(`Principal ${id} is a ${existing.kind}, not a member`);
  if (existing && existing.householdId !== householdId) {
    throw new Error(`Member ${id} belongs to household ${existing.householdId}, not ${householdId}`);
  }
  await prisma.$transaction(async (tx) => {
    await tx.principal.upsert({ where: { id }, create: { id, kind: "member", householdId }, update: {} });
    await tx.member.upsert({ where: { id }, create: { id, householdId, displayName }, update: { displayName } });
    if ((await tx.memberRole.count({ where: { memberId: id } })) > 0) return;
    const starter = await tx.role.findUnique({ where: { householdId_name: { householdId, name: starterRole } }, select: { id: true } });
    if (!starter) throw new Error(`There is no role named ${starterRole} in household ${householdId}`);
    await tx.memberRole.create({ data: { memberId: id, roleId: starter.id } });
  });
}

/** Every principal in the household, with an agent's owners, as the lookup `validateOwnership` walks. */
async function householdOwnerLookup(tx: Prisma.TransactionClient, householdId: string): Promise<OwnerLookup> {
  const principals = await tx.principal.findMany({
    where: { householdId },
    select: { id: true, kind: true, agent: { select: { owners: { select: { ownerId: true } } } } },
  });
  const byId = new Map(
    principals.map((p) => [p.id, { kind: p.kind, ownerIds: p.agent?.owners.map((o) => o.ownerId) ?? [] }]),
  );
  return (id) => byId.get(id);
}

/**
 * Insert or update an agent, replace its owners, and add a new version when `config`
 * differs from the latest one. Throws on a permission outside the catalog or an
 * invalid chain of owners, before writing anything.
 */
export async function upsertAgent(prisma: PrismaClient, agentInput: Agent, configInput: AgentConfig): Promise<void> {
  const agent = AgentSchema.parse(agentInput);
  const config = AgentConfigSchema.parse(configInput);

  const unknown = agent.permissions.filter((permission) => !CATALOG.has(permission));
  if (unknown.length > 0) {
    throw new Error(`Agent ${agent.handle} has permissions not in the catalog: ${unknown.join(", ")}`);
  }

  // JSONB drops undefined values; compare and store the same plain JSON.
  const configJson = JSON.parse(JSON.stringify(config)) as Prisma.InputJsonObject;
  const { id, householdId, handle, displayName, permissions, ownerIds } = agent;

  // Read the owner graph and write in one serializable transaction, so two
  // concurrent upserts cannot each pass the check and together form a cycle.
  // Postgres aborts one of two conflicting serializable transactions; retry it.
  await serializable(prisma, async (tx) => {
    const existing = await tx.principal.findUnique({ where: { id }, select: { kind: true, householdId: true } });
    if (existing && existing.kind !== "agent") throw new Error(`Principal ${id} is a ${existing.kind}, not an agent`);
    if (existing && existing.householdId !== householdId) {
      throw new Error(`Agent ${id} belongs to household ${existing.householdId}, not ${householdId}`);
    }

    const lookup = await householdOwnerLookup(tx, householdId);
    const ownership = validateOwnership(id, ownerIds, lookup);
    if (!ownership.ok) throw new Error(`Agent ${handle} has invalid owners: ${ownership.reason}`);

    await tx.principal.upsert({ where: { id }, create: { id, kind: "agent", householdId }, update: {} });
    await tx.agent.upsert({
      where: { id },
      create: { id, householdId, handle, displayName, permissions },
      update: { handle, displayName, permissions },
    });

    await tx.agentOwner.deleteMany({ where: { agentId: id } });
    await tx.agentOwner.createMany({ data: ownerIds.map((ownerId) => ({ agentId: id, ownerId })) });

    const latest = await tx.agentVersion.findFirst({ where: { agentId: id }, orderBy: { version: "desc" } });
    if (latest && isDeepStrictEqual(latest.config, configJson)) return;
    await tx.agentVersion.create({ data: { agentId: id, version: (latest?.version ?? 0) + 1, config: configJson } });
  });
}
