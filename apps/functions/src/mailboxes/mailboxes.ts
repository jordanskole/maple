// Connected mailboxes: a person connects their own Gmail, lists it and disconnects it. Each mailbox is a row, and its
// refresh token is a secret at `mailboxTokenName`. Never log, return or put in an error a token, a code, a state, an
// address of another person or Google's reply: a log line names the mailbox id and the call.
import {
  accessToken,
  authorizationUrl,
  exchangeCode,
  hashState,
  mailboxTokenName,
  pkcePair,
  profileAddress,
  randomState,
  revoke,
  type GoogleClient,
  type SecretStore,
} from "@maple/gmail";
import {
  findOwnMailbox,
  listMailboxes,
  markDisconnected,
  otherConnectedWithAddress,
  saveConnectAttempt,
  takeConnectAttempt,
  upsertConnectedMailbox,
  type MailboxRow,
  type PrismaClient,
} from "@maple/prisma";
import {
  hasPermission,
  PERMISSIONS,
  type FinishGmailConnectRequest,
  type ListMailboxesResponse,
  type Mailbox,
  type MailboxResponse,
  type StartGmailConnectResponse,
} from "@maple/schema";
import type { Caller } from "../shared/caller.js";
import { ApiError } from "../shared/errors.js";

/** `google` is null when the deployment has no Google client. `webOrigins` are the web app's, where Google may send people back. */
export type MailboxDeps = {
  prisma: PrismaClient;
  secrets: SecretStore;
  google: () => Promise<GoogleClient | null>;
  webOrigins: string[];
  fetchImpl?: typeof fetch;
};

/** What disconnecting needs: removing a person does it too. */
export type DisconnectDeps = Pick<MailboxDeps, "prisma" | "secrets" | "fetchImpl">;

const GMAIL_READONLY = "https://www.googleapis.com/auth/gmail.readonly";
const RETURN_PATH = "/connections/gmail";
const ATTEMPT_MS = 10 * 60 * 1000;

const didntWork = () => new ApiError("VALIDATION_ERROR", "That connection didn't work. Try again.");
const notSetUp = () => new ApiError("CONFLICT", "Gmail isn't set up for this household yet.");
const noSuchMailbox = () => new ApiError("NOT_FOUND", "There is no such mailbox.");
/** A server fault after Google answered. `cause` is logged; the messages of `@maple/gmail`'s errors hold no secret. */
const failedAfterGoogle = (cause: Error | undefined) =>
  new ApiError("INTERNAL_ERROR", "Gmail couldn't be connected. Try again.", undefined, { cause });

/** Google didn't take the revoke. `cause` is logged; the messages of `@maple/gmail`'s errors hold no secret. */
const revokeFailed = (cause: Error | undefined) =>
  new ApiError("INTERNAL_ERROR", "Gmail couldn't be disconnected. Try again.", undefined, { cause });

/**
 * Reads the Google client once per container: a client found is kept, while none (not set up yet) or a failed read
 * is read again next time, so setting Gmail up or a passing SSM fault needs no redeploy.
 */
export function cachedGoogleClient(read: () => Promise<GoogleClient | null>): () => Promise<GoogleClient | null> {
  let found: GoogleClient | null = null;
  return async () => (found ??= await read());
}

/** The stack's comma-separated web URLs (`WEB_URLS`), as origins. */
export function webOriginsFrom(list: string): string[] {
  return list
    .split(",")
    .map((url) => url.trim())
    .filter((url) => url !== "")
    .map((url) => new URL(url).origin);
}

function toMailbox(row: MailboxRow): Mailbox {
  return {
    id: row.id,
    provider: row.provider,
    address: row.address,
    connectedAt: row.connectedAt.toISOString(),
    status: row.disconnectedAt ? "disconnected" : row.needsReconnect ? "needsReconnect" : "connected",
  };
}

/**
 * Whether the caller could connect Gmail now. The Google client is read only for someone who may connect mail, and a
 * failed read counts as "not set up", so the list (and Disconnect) never depends on it. The log names the call only.
 */
async function gmailAvailableTo(deps: MailboxDeps, caller: Caller): Promise<boolean> {
  if (!hasPermission(caller.permissions, PERMISSIONS.READ_MAIL_SELF)) return false;
  try {
    return (await deps.google()) !== null;
  } catch {
    console.error("Reading the Google client for the mailbox list failed");
    return false;
  }
}

/** The caller's own mailboxes, disconnected ones included, and whether they can connect one now. */
export async function listOwnMailboxes(deps: MailboxDeps, caller: Caller): Promise<ListMailboxesResponse> {
  const [gmailAvailable, rows] = await Promise.all([gmailAvailableTo(deps, caller), listMailboxes(deps.prisma, caller.id)]);
  return { gmailAvailable, mailboxes: rows.map(toMailbox) };
}

/** Where Google sends the browser back: the calling page's origin, if it is one of the web app's, and the return path. */
function returnUrlFor(webOrigins: readonly string[], origin: string): string {
  let parsed: string;
  try {
    parsed = new URL(origin).origin;
  } catch {
    throw new ApiError("VALIDATION_ERROR", "Connect Gmail from maple's own web app.");
  }
  if (!webOrigins.includes(parsed)) throw new ApiError("VALIDATION_ERROR", "Connect Gmail from maple's own web app.");
  return parsed + RETURN_PATH;
}

/** Save an attempt, good for 10 minutes, and give Google's address to go to. Only a hash of the state is kept. */
export async function startGmailConnect(deps: MailboxDeps, caller: Caller, origin: string): Promise<StartGmailConnectResponse> {
  const returnUrl = returnUrlFor(deps.webOrigins, origin);
  const client = await deps.google();
  if (!client) throw notSetUp();

  const state = randomState();
  const { verifier, challenge } = pkcePair();
  await saveConnectAttempt(deps.prisma, {
    stateHash: hashState(state),
    memberId: caller.id,
    codeVerifier: verifier,
    returnUrl,
    expiresAt: new Date(Date.now() + ATTEMPT_MS),
  });
  return { url: authorizationUrl({ client, redirectUri: returnUrl, state, codeChallenge: challenge }) };
}

/**
 * Use up the attempt, exchange the code, check the scope, read the address, then save the mailbox and its token.
 *
 * Revoking may cut off every token maple holds for the Google account, so a new token is revoked on failure only once
 * its address is known and no connected mailbox has it. Before then (the scope not granted, the profile call failing)
 * it is dropped unrevoked: the grant it leaves may be the other parent's too.
 */
export async function finishGmailConnect(deps: MailboxDeps, caller: Caller, input: FinishGmailConnectRequest): Promise<MailboxResponse> {
  const attempt = await takeConnectAttempt(deps.prisma, hashState(input.state));
  if (!attempt || attempt.expiresAt.getTime() <= Date.now() || attempt.memberId !== caller.id) throw didntWork();
  const client = await deps.google();
  if (!client) throw notSetUp();
  const fetchImpl = deps.fetchImpl ?? fetch;

  const granted = await exchangeCode({ client, code: input.code, redirectUri: attempt.returnUrl, codeVerifier: attempt.codeVerifier }, fetchImpl).catch(
    (error: unknown) => {
      throw failedAfterGoogle(error instanceof Error ? error : undefined);
    },
  );
  if (!granted.scopes.includes(GMAIL_READONLY)) throw didntWork();
  const refreshToken = granted.refreshToken;
  const address = await accessToken({ client, refreshToken }, fetchImpl)
    .then((token) => profileAddress(token, fetchImpl))
    .then((found) => found.toLowerCase())
    .catch((error: unknown) => {
      throw failedAfterGoogle(error instanceof Error ? error : undefined);
    });

  return { mailbox: toMailbox(await saveMailbox({ ...deps, fetchImpl }, caller.id, address, refreshToken)) };
}

/**
 * Save the row and the token so a row is never left connected without one.
 * - An address the person already has: the token is written first, under the mailbox's id, then the row's marks are
 *   cleared. If the write fails, the old row and token stand; the new token shares the old one's grant, so it is
 *   revoked only when the old mailbox is disconnected and nobody else has the address.
 * - A new address: the row, then the token. If the write fails, the row is marked disconnected and the token revoked
 *   unless someone else has the address connected.
 */
async function saveMailbox(deps: DisconnectDeps & { fetchImpl: typeof fetch }, memberId: string, address: string, refreshToken: string): Promise<MailboxRow> {
  const existing = (await listMailboxes(deps.prisma, memberId)).find((row) => row.address === address);
  const revokeUnlessShared = async (row: MailboxRow) => {
    if (await otherConnectedWithAddress(deps.prisma, row)) return;
    await revoke(refreshToken, deps.fetchImpl).catch((error: unknown) => console.error(`Revoking the new token for mailbox ${row.id} at Google failed:`, error));
  };

  if (existing) {
    try {
      await deps.secrets.put(mailboxTokenName(memberId, existing.id), refreshToken);
    } catch (error) {
      if (existing.disconnectedAt) await revokeUnlessShared(existing).catch((error: unknown) => console.error(`Checking mailbox ${existing.id} before revoking failed:`, error));
      throw failedAfterGoogle(error instanceof Error ? error : undefined);
    }
    return upsertConnectedMailbox(deps.prisma, { memberId, provider: "gmail", address });
  }

  const row = await upsertConnectedMailbox(deps.prisma, { memberId, provider: "gmail", address });
  try {
    await deps.secrets.put(mailboxTokenName(memberId, row.id), refreshToken);
  } catch (error) {
    await markDisconnected(deps.prisma, row.id)
      .then(() => revokeUnlessShared(row))
      .catch((error: unknown) => console.error(`Marking mailbox ${row.id} disconnected after its token wasn't stored failed:`, error));
    throw failedAfterGoogle(error instanceof Error ? error : undefined);
  }
  return row;
}

/**
 * Mark the mailbox disconnected, revoke maple's access at Google unless another connected mailbox has the same
 * address (revoking may cut that one off too), then delete the token.
 *
 * The token is deleted only after a revoke succeeds, or when none is needed. If the revoke fails (a timeout, a 5xx,
 * Google unreachable), the token is kept, the failure is logged, and this throws: the person sees an error, and a
 * repeat finds the row disconnected, reads the token and revokes again. A crash before the delete is repeated the same
 * way. So doing it again is always safe.
 */
async function disconnect(deps: DisconnectDeps, mailbox: MailboxRow): Promise<void> {
  const name = mailboxTokenName(mailbox.memberId, mailbox.id);
  const token = await deps.secrets.get(name);
  if (!mailbox.disconnectedAt) await markDisconnected(deps.prisma, mailbox.id);
  if (token !== null && !(await otherConnectedWithAddress(deps.prisma, mailbox))) {
    await revoke(token, deps.fetchImpl ?? fetch).catch((error: unknown) => {
      console.error(`Revoking mailbox ${mailbox.id} at Google failed; its token is kept for a retry.`);
      throw revokeFailed(error instanceof Error ? error : undefined);
    });
  }
  await deps.secrets.delete(name);
}

/** The caller's own mailbox only: anyone else's is the same 404 as one that doesn't exist. */
export async function disconnectOwnMailbox(deps: DisconnectDeps, caller: Caller, id: string): Promise<MailboxResponse> {
  const mailbox = await findOwnMailbox(deps.prisma, caller.id, id);
  if (!mailbox) throw noSuchMailbox();
  await disconnect(deps, mailbox);
  const now = await findOwnMailbox(deps.prisma, caller.id, id);
  if (!now) throw noSuchMailbox();
  return { mailbox: toMailbox(now) };
}

/**
 * Every mailbox of a removed person. It never throws: each failure is logged and the rest go on. A mailbox whose revoke
 * failed keeps its token, but nothing retries it yet: the removed person can't press Retry. A sweep that retries kept
 * tokens is a follow-up.
 */
export async function disconnectAllMailboxes(deps: DisconnectDeps, memberId: string): Promise<void> {
  const mailboxes = await listMailboxes(deps.prisma, memberId).catch((error: unknown) => {
    console.error(`Listing the mailboxes of removed member ${memberId} failed:`, error);
    return [];
  });
  for (const mailbox of mailboxes) {
    await disconnect(deps, mailbox).catch((error: unknown) => console.error(`Disconnecting mailbox ${mailbox.id} of a removed person failed:`, error));
  }
}
