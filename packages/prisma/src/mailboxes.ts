import { Prisma, type PrismaClient } from "./generated/client.js";

type Db = PrismaClient | Prisma.TransactionClient;

export type MailboxRow = {
  id: string;
  memberId: string;
  provider: "gmail";
  address: string;
  connectedAt: Date;
  needsReconnect: boolean;
  disconnectedAt: Date | null;
};

export type ConnectAttempt = { memberId: string; codeVerifier: string; returnUrl: string; expiresAt: Date };

const mailboxColumns = {
  id: true,
  memberId: true,
  provider: true,
  address: true,
  connectedAt: true,
  needsReconnect: true,
  disconnectedAt: true,
} as const;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The column is text so another provider needs no migration; only "gmail" is ever written. */
function toRow(row: Omit<MailboxRow, "provider"> & { provider: string }): MailboxRow {
  if (row.provider !== "gmail") throw new Error(`Mailbox ${row.id} has an unknown provider`);
  return { ...row, provider: "gmail" };
}

/**
 * Record that a member connected an address. A new row, or the existing one with the disconnected and
 * needs-reconnect marks cleared; the id never changes, so automations naming it keep working.
 */
export async function upsertConnectedMailbox(
  db: Db,
  data: { memberId: string; provider: "gmail"; address: string },
): Promise<MailboxRow> {
  const address = data.address.toLowerCase();
  const key = { memberId: data.memberId, provider: data.provider, address };
  const row = await db.mailbox.upsert({
    where: { memberId_provider_address: key },
    create: key,
    update: { disconnectedAt: null, needsReconnect: false, connectedAt: new Date() },
    select: mailboxColumns,
  });
  return toRow(row);
}

/** All of a member's mailboxes, disconnected ones included, by address. */
export async function listMailboxes(db: Db, memberId: string): Promise<MailboxRow[]> {
  const rows = await db.mailbox.findMany({ where: { memberId }, orderBy: { address: "asc" }, select: mailboxColumns });
  return rows.map(toRow);
}

/** Null for another member's mailbox or an id that is not a UUID. */
export async function findOwnMailbox(db: Db, memberId: string, id: string): Promise<MailboxRow | null> {
  if (!UUID.test(id)) return null;
  const row = await db.mailbox.findFirst({ where: { id, memberId }, select: mailboxColumns });
  return row ? toRow(row) : null;
}

export async function markDisconnected(db: Db, id: string): Promise<void> {
  await db.mailbox.update({ where: { id }, data: { disconnectedAt: new Date() } });
}

export async function markNeedsReconnect(db: Db, id: string): Promise<void> {
  await db.mailbox.update({ where: { id }, data: { needsReconnect: true } });
}

/** True if any other row, in any household, is connected with the same provider and address. */
export async function otherConnectedWithAddress(
  db: Db,
  data: { id: string; provider: "gmail"; address: string },
): Promise<boolean> {
  const count = await db.mailbox.count({
    where: { id: { not: data.id }, provider: data.provider, address: data.address.toLowerCase(), disconnectedAt: null },
  });
  return count > 0;
}

/** Save the start of a trip to Google. Expired attempts are deleted first. */
export async function saveConnectAttempt(
  db: Db,
  data: { stateHash: string; memberId: string; codeVerifier: string; returnUrl: string; expiresAt: Date },
): Promise<void> {
  await db.mailboxConnectAttempt.deleteMany({ where: { expiresAt: { lt: new Date() } } });
  await db.mailboxConnectAttempt.create({ data });
}

/**
 * Delete and return an attempt in one statement, so it can be used once, even under a
 * race: whoever loses the race finds no row (P2025) and gets `null`.
 */
export async function takeConnectAttempt(db: Db, stateHash: string): Promise<ConnectAttempt | null> {
  try {
    return await db.mailboxConnectAttempt.delete({
      where: { stateHash },
      select: { memberId: true, codeVerifier: true, returnUrl: true, expiresAt: true },
    });
  } catch (error: unknown) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025") return null;
    throw error;
  }
}
