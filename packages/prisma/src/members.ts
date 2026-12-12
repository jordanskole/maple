import { STARTER_ROLES, effectivePermissions, type HouseholdRole } from "@maple/schema";
import type { Prisma, PrismaClient } from "./generated/client.js";

type Db = PrismaClient | Prisma.TransactionClient;

export type MemberWithRoles = {
  id: string;
  householdId: string;
  displayName: string;
  removedAt: Date | null;
  roles: HouseholdRole[];
  /** The union of the roles' permissions. */
  permissions: string[];
};

const withRoles = { roles: { select: { role: true } } } as const;

type MemberRow = Prisma.MemberGetPayload<{ include: typeof withRoles }>;

function toRole(role: { id: string; name: string; permissions: string[] }): HouseholdRole {
  return { id: role.id, name: role.name, permissions: role.permissions };
}

function toMember(row: MemberRow): MemberWithRoles {
  const roles = row.roles.map((memberRole) => toRole(memberRole.role)).sort((a, b) => a.name.localeCompare(b.name));
  return {
    id: row.id,
    householdId: row.householdId,
    displayName: row.displayName,
    removedAt: row.removedAt,
    roles,
    permissions: effectivePermissions(roles),
  };
}

async function insertMember(
  tx: Prisma.TransactionClient,
  data: { householdId: string; displayName: string; roleIds: string[] },
): Promise<{ id: string }> {
  const roleIds = [...new Set(data.roleIds)];
  const inHousehold = await tx.role.count({ where: { id: { in: roleIds }, householdId: data.householdId } });
  if (inHousehold !== roleIds.length) throw new Error("A role is not in this household");

  const principal = await tx.principal.create({
    data: { kind: "member", householdId: data.householdId },
    select: { id: true },
  });
  await tx.member.create({
    data: {
      id: principal.id,
      householdId: data.householdId,
      displayName: data.displayName,
      roles: { create: roleIds.map((roleId) => ({ roleId })) },
    },
  });
  return principal;
}

/**
 * Create a member, its principal (same id) and its roles. Given a PrismaClient it
 * opens its own transaction; given a transaction it joins it. Throws, writing
 * nothing, when a role belongs to another household.
 */
export async function createMember(
  db: Db,
  data: { householdId: string; displayName: string; roleIds: string[] },
): Promise<{ id: string }> {
  // A transaction client has no $connect (Prisma removes it), so this tells the two apart; $transaction exists on both.
  if ("$connect" in db) return db.$transaction((tx) => insertMember(tx, data));
  return insertMember(db, data);
}

/** A member with their roles and permissions, removed or not. */
export async function findMember(db: Db, id: string): Promise<MemberWithRoles | null> {
  const row = await db.member.findUnique({ where: { id }, include: withRoles });
  return row && toMember(row);
}

/** Everyone in the household, removed members included, by display name. */
export async function listMembers(prisma: PrismaClient, householdId: string): Promise<MemberWithRoles[]> {
  const rows = await prisma.member.findMany({ where: { householdId }, include: withRoles, orderBy: { displayName: "asc" } });
  return rows.map(toMember);
}

export async function listRoles(prisma: PrismaClient, householdId: string): Promise<HouseholdRole[]> {
  const rows = await prisma.role.findMany({ where: { householdId }, orderBy: { name: "asc" } });
  return rows.map(toRole);
}

/** Create the starter roles a household is missing. A role that exists is left exactly as it is, edited or not. */
export async function ensureStarterRoles(prisma: Db, householdId: string): Promise<void> {
  await prisma.role.createMany({
    data: Object.entries(STARTER_ROLES).map(([name, permissions]) => ({ householdId, name, permissions: [...permissions] })),
    skipDuplicates: true,
  });
}
