import type { Prisma, PrismaClient } from "./generated/client.js";

type Db = PrismaClient | Prisma.TransactionClient;

export type AppRow = {
  id: string;
  householdId: string;
  name: string;
  clientId: string;
  redirectUrls: string[];
  scopes: string[];
  createdAt: Date;
  removedAt: Date | null;
};

const appColumns = {
  id: true,
  householdId: true,
  name: true,
  clientId: true,
  redirectUrls: true,
  scopes: true,
  createdAt: true,
  removedAt: true,
} as const;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** How long a grant's `lastUsedAt` stands before the next use writes it again. */
const TOUCH_EVERY_MS = 15 * 60_000;

/** Register an app. The caller checks permissions, and that the scopes are ones an app may hold. */
export async function createApp(
  db: Db,
  data: { householdId: string; name: string; clientId: string; redirectUrls: string[]; scopes: string[]; createdById: string },
): Promise<AppRow> {
  return db.app.create({ data, select: appColumns });
}

/** Removed apps included, so the trigger can tell a removed app from the web client. */
export async function findAppByClientId(db: Db, clientId: string): Promise<AppRow | null> {
  return db.app.findUnique({ where: { clientId }, select: appColumns });
}

/** Removed apps included. Null for a malformed id or another household's app. */
export async function findApp(db: Db, householdId: string, id: string): Promise<AppRow | null> {
  // An id that is not a UUID names no app; Postgres would only say it can't cast it.
  if (!UUID.test(id)) return null;
  return db.app.findFirst({ where: { id, householdId }, select: appColumns });
}

/** Case-insensitive, among apps not removed. */
export async function appNameTaken(db: Db, householdId: string, name: string): Promise<boolean> {
  // Prisma compares without case by using the name as an ILIKE pattern, where these three characters are special.
  const literal = name.replace(/[\\%_]/g, "\\$&");
  const count = await db.app.count({ where: { householdId, removedAt: null, name: { equals: literal, mode: "insensitive" } } });
  return count > 0;
}

/** The household's apps that are not removed, by name, with who registered each and how many people allowed it. */
export async function listApps(db: Db, householdId: string): Promise<(AppRow & { registeredBy: string | null; people: number })[]> {
  const rows = await db.app.findMany({
    where: { householdId, removedAt: null },
    select: { ...appColumns, createdBy: { select: { member: { select: { displayName: true } } } }, _count: { select: { grants: true } } },
  });
  return rows
    .map(({ createdBy, _count, ...app }) => ({ ...app, registeredBy: createdBy.member?.displayName ?? null, people: _count.grants }))
    // A fixed locale, so the order is the same on a laptop and on Lambda.
    .sort((a, b) => a.name.localeCompare(b.name, "en"));
}

/** Mark the app removed and delete every grant, which cuts it off at once. Keeps the first `removedAt`. */
export async function removeApp(tx: Prisma.TransactionClient, id: string): Promise<void> {
  await tx.app.updateMany({ where: { id, removedAt: null }, data: { removedAt: new Date() } });
  await tx.appGrant.deleteMany({ where: { appId: id } });
}

/**
 * Allow an app for a person, or change what they allowed. It doesn't check whether the app is removed or
 * whether the person shares its household: the caller does, and `findGrant` refuses such a grant regardless.
 */
export async function allowApp(db: Db, data: { appId: string; memberId: string; scopes: string[] }): Promise<void> {
  const { appId, memberId, scopes } = data;
  await db.appGrant.upsert({
    where: { appId_memberId: { appId, memberId } },
    create: { appId, memberId, scopes },
    update: { scopes },
  });
}

/** Fine when there is no grant. */
export async function disconnectApp(db: Db, appId: string, memberId: string): Promise<void> {
  await db.appGrant.deleteMany({ where: { appId, memberId } });
}

/** Every app a person has allowed, for when they are signed out everywhere or removed. */
export async function disconnectAllApps(db: Db, memberId: string): Promise<void> {
  await db.appGrant.deleteMany({ where: { memberId } });
}

export type ConnectedAppRow = { id: string; name: string; scopes: string[]; grantedAt: Date; lastUsedAt: Date | null };

/** The apps a person has allowed, by name. */
export async function listConnectedApps(db: Db, memberId: string): Promise<ConnectedAppRow[]> {
  const rows = await db.appGrant.findMany({
    where: { memberId, app: { removedAt: null } },
    select: { scopes: true, grantedAt: true, lastUsedAt: true, app: { select: { id: true, name: true } } },
  });
  return rows
    .map((row) => ({ id: row.app.id, name: row.app.name, scopes: row.scopes, grantedAt: row.grantedAt, lastUsedAt: row.lastUsedAt }))
    .sort((a, b) => a.name.localeCompare(b.name, "en"));
}

export type Grant = { app: { id: string; name: string; clientId: string }; memberId: string; scopes: string[]; lastUsedAt: Date | null };

/**
 * The one answer to "may this app act for this person?". Null unless the app isn't removed, the
 * member isn't removed, both share a household and a grant exists.
 */
export async function findGrant(db: Db, clientId: string, memberId: string): Promise<Grant | null> {
  const row = await db.appGrant.findFirst({
    where: { memberId, app: { clientId, removedAt: null }, member: { removedAt: null } },
    select: { scopes: true, lastUsedAt: true, memberId: true, app: { select: { id: true, name: true, clientId: true, householdId: true } }, member: { select: { householdId: true } } },
  });
  if (row === null || row.app.householdId !== row.member.householdId) return null;
  return { app: { id: row.app.id, name: row.app.name, clientId: row.app.clientId }, memberId: row.memberId, scopes: row.scopes, lastUsedAt: row.lastUsedAt };
}

/** Writes only when `lastUsedAt` is null or 15 minutes old or more, so reading is not a write, or even a query, each time. */
export async function touchGrant(db: Db, grant: Grant, now: Date): Promise<void> {
  const staleBefore = new Date(now.getTime() - TOUCH_EVERY_MS);
  if (grant.lastUsedAt !== null && grant.lastUsedAt > staleBefore) return;
  // Checked again here: another request may have written it since the grant was read.
  await db.appGrant.updateMany({
    where: { appId: grant.app.id, memberId: grant.memberId, OR: [{ lastUsedAt: null }, { lastUsedAt: { lte: staleBefore } }] },
    data: { lastUsedAt: now },
  });
}
