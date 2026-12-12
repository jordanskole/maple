import type { PrismaClient } from "@maple/prisma";
import {
  AgentConfigSchema,
  AgentSchema,
  type Agent,
  type AgentConfig,
  type AgentSummary,
  type RoomMember,
} from "@maple/schema";

export type LoadedAgent = { agent: Agent; versionId: string; version: number; config: AgentConfig };

export class AgentNotFoundError extends Error {
  constructor(agentId: string) {
    super(`Agent ${agentId} not found`);
    this.name = "AgentNotFoundError";
  }
}

export class AgentDefinitionError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "AgentDefinitionError";
  }
}

/** Load an agent and its latest version, validated. */
export async function loadAgent(prisma: PrismaClient, agentId: string): Promise<LoadedAgent> {
  const row = await prisma.agent.findUnique({
    where: { id: agentId },
    include: { owners: true, versions: { orderBy: { version: "desc" }, take: 1 } },
  });
  if (!row) throw new AgentNotFoundError(agentId);

  const latest = row.versions[0];
  if (!latest) throw new AgentDefinitionError(`Agent ${row.handle} has no version`);

  const config = AgentConfigSchema.safeParse(latest.config);
  if (!config.success) {
    throw new AgentDefinitionError(`Agent ${row.handle} version ${latest.version} has an invalid config`, {
      cause: config.error,
    });
  }

  const agent = AgentSchema.safeParse({
    id: row.id,
    householdId: row.householdId,
    ownerIds: row.owners.map((o) => o.ownerId),
    handle: row.handle,
    displayName: row.displayName,
    permissions: row.permissions,
  });
  if (!agent.success) {
    throw new AgentDefinitionError(`Agent ${row.handle} has an invalid definition`, { cause: agent.error });
  }

  return { agent: agent.data, versionId: latest.id, version: latest.version, config: config.data };
}

export async function listAgents(prisma: PrismaClient, householdId: string): Promise<AgentSummary[]> {
  return prisma.agent.findMany({
    where: { householdId },
    select: { id: true, handle: true, displayName: true },
    orderBy: { displayName: "asc" },
  });
}

export type PrincipalName = { name: string; kind: "member" | "agent" };

/** Display names and kinds of the members and agents with these ids. */
export async function principalNames(
  prisma: PrismaClient,
  ids: readonly string[],
): Promise<Map<string, PrincipalName>> {
  const where = { id: { in: [...ids] } };
  const [members, agents] = await Promise.all([
    prisma.member.findMany({ where, select: { id: true, displayName: true } }),
    prisma.agent.findMany({ where, select: { id: true, displayName: true } }),
  ]);
  return new Map<string, PrincipalName>([
    ...members.map((m) => [m.id, { name: m.displayName, kind: "member" }] as const),
    ...agents.map((a) => [a.id, { name: a.displayName, kind: "agent" }] as const),
  ]);
}

/** The same, for a stored room: from its own members, so nothing is looked up across households. */
export function memberNames(members: readonly RoomMember[]): Map<string, PrincipalName> {
  return new Map(members.map((m) => [m.principalId, { name: m.displayName, kind: m.kind }]));
}
