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
  type Role,
} from "@maple/schema";
import type { Prisma, PrismaClient } from "./generated/client.js";

const CATALOG: ReadonlySet<string> = new Set(Object.values(PERMISSIONS));

/** Create a member and its principal (same id) in one transaction. Omit `id` to let Postgres generate one. */
export async function createMember(
  prisma: PrismaClient,
  data: { id?: string; householdId: string; displayName: string; role: Role },
): Promise<{ id: string }> {
  return prisma.$transaction(async (tx) => {
    const principal = await tx.principal.create({
      data: { id: data.id, kind: "member", householdId: data.householdId },
      select: { id: true },
    });
    await tx.member.create({
      data: { id: principal.id, householdId: data.householdId, displayName: data.displayName, role: data.role },
    });
    return principal;
  });
}

/** Insert or update a member with a fixed id (fixtures), and its principal. Safe to run repeatedly. */
export async function upsertMember(prisma: PrismaClient, member: Member): Promise<void> {
  const { id, householdId, displayName, role } = MemberSchema.parse(member);
  const existing = await prisma.principal.findUnique({ where: { id }, select: { kind: true, householdId: true } });
  if (existing && existing.kind !== "member") throw new Error(`Principal ${id} is a ${existing.kind}, not a member`);
  if (existing && existing.householdId !== householdId) {
    throw new Error(`Member ${id} belongs to household ${existing.householdId}, not ${householdId}`);
  }
  await prisma.$transaction(async (tx) => {
    await tx.principal.upsert({ where: { id }, create: { id, kind: "member", householdId }, update: {} });
    await tx.member.upsert({ where: { id }, create: { id, householdId, displayName, role }, update: { displayName, role } });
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
  await retrySerializationFailures(() =>
    prisma.$transaction(
      async (tx) => {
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
      },
      { isolationLevel: "Serializable" },
    ),
  );
}

/** Prisma's code for a transaction Postgres aborted on a write conflict or deadlock. */
const SERIALIZATION_FAILURE = "P2034";
const MAX_ATTEMPTS = 5;

async function retrySerializationFailures<T>(run: () => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await run();
    } catch (error) {
      const code = (error as { code?: unknown } | null)?.code;
      if (code !== SERIALIZATION_FAILURE || attempt >= MAX_ATTEMPTS) throw error;
    }
  }
}
