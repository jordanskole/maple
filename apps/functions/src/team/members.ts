// The team's logic. It does not import Hono, so the routes stay thin and this can be tested without HTTP.
import {
  AccountError,
  assertAccountAvailable,
  changeUsername,
  disableAccount,
  enableAccount,
  resetPassword,
  setUpAccount,
  type Accounts,
} from "@maple/identity/aws";
import {
  createMember,
  disconnectAllApps,
  findMember,
  listMembers,
  listRoles,
  serializable,
  type MemberWithRoles,
  type Prisma,
  type PrismaClient,
} from "@maple/prisma";
import {
  ADDED_WITHOUT_SIGN_IN,
  canAssign,
  checkManage,
  MANAGE_PERMISSIONS,
  type CreateMemberRequest,
  type CredentialsResponse,
  type HouseholdRole,
  type ManageAction,
  type ManageResult,
  type SetUpSignInRequest,
  type TeamMember,
} from "@maple/schema";
import { z } from "zod";
import { disconnectAllMailboxes, type DisconnectDeps } from "../mailboxes/mailboxes.js";
import { assertHolds, identityOfCaller, loadCaller, type Caller } from "../shared/caller.js";
import { ApiError } from "../shared/errors.js";

/** `secrets` and `fetchImpl` are for disconnecting a removed person's mailboxes. */
export type TeamDeps = { prisma: PrismaClient; accounts: Accounts } & DisconnectDeps;

type Tx = Prisma.TransactionClient;

// ---- Reading ----

/** A member as the API describes them. `account` is null when they have no sign-in. */
function toTeamMember(member: MemberWithRoles, account: TeamMember["account"]): TeamMember {
  return {
    id: member.id,
    displayName: member.displayName,
    roles: member.roles,
    account,
    removedAt: member.removedAt ? member.removedAt.toISOString() : null,
  };
}

/**
 * Everyone in the caller's household, removed people included. A member's username comes from their account:
 * IdentityLink finds the account, the user pool holds the username. The provider's own ids stay in here.
 */
export async function listTeam(deps: TeamDeps, caller: Caller): Promise<TeamMember[]> {
  const members = await listMembers(deps.prisma, caller.householdId);
  const links = await deps.accounts.links.linksForMembers(members.map((m) => m.id)); // member id -> sub
  const usernameBySub = new Map((await deps.accounts.store.list()).map((u) => [u.sub, u.preferredUsername]));

  return members.map((member) => {
    const sub = links.get(member.id);
    // No link: no sign-in. A link whose account is gone: a sign-in with no name to show.
    return toTeamMember(member, sub === undefined ? null : { username: usernameBySub.get(sub) ?? null });
  });
}

/** One member, with the username looked up as `listTeam` does. */
async function withAccount(deps: TeamDeps, member: MemberWithRoles): Promise<TeamMember> {
  const link = await deps.accounts.links.findLinkByMember(member.id);
  if (!link) return toTeamMember(member, null);
  const user = await deps.accounts.store.findBySub(link.providerUserId);
  return toTeamMember(member, { username: user?.preferredUsername ?? null });
}

export function listHouseholdRoles(deps: TeamDeps, caller: Caller): Promise<HouseholdRole[]> {
  return listRoles(deps.prisma, caller.householdId);
}

// ---- Checks, made inside a write's transaction ----

const REFUSALS: Record<Extract<ManageResult, { ok: false }>["reason"], string> = {
  self: "You can't do this to yourself.",
  "target-holds-more": "This person has permissions you don't have.",
  "grant-not-held": "You can't give a role with permissions you don't have.",
};

/** The caller as they are now: 401 if they were removed, or their app disconnected, since the request began, 403 if they lost the permission. */
async function recheckCaller(tx: Tx, caller: Caller, action: keyof typeof MANAGE_PERMISSIONS): Promise<Caller> {
  const current = await loadCaller(tx, identityOfCaller(caller));
  assertHolds(current, MANAGE_PERMISSIONS[action]);
  return current;
}

/** The target, or one 404 for a malformed id, an unknown one and a person in another household alike. */
async function findTarget(tx: Tx, caller: Caller, id: string): Promise<MemberWithRoles> {
  const target = z.uuid().safeParse(id).success ? await findMember(tx, id) : null;
  if (!target || target.householdId !== caller.householdId) {
    throw new ApiError("NOT_FOUND", "There is no such person in your household.");
  }
  return target;
}

/** The managing rules (403), then a removed target (409): only removing and restoring act on a removed person. */
function assertCanManage(caller: Caller, target: MemberWithRoles, action: ManageAction, addedRoles?: HouseholdRole[]): void {
  const result = checkManage({
    callerId: caller.id,
    callerPermissions: caller.permissions,
    targetId: target.id, // from the database: the id in the request may be the same UUID written in capitals
    targetPermissions: target.permissions,
    action,
    addedRoles,
  });
  if (!result.ok) throw new ApiError("FORBIDDEN", REFUSALS[result.reason]);
  if (target.removedAt && action !== "remove" && action !== "restore") {
    throw new ApiError("CONFLICT", "This person was removed. Restore them first.");
  }
}

/** Every check for an action on one person, on what the database holds now. */
async function checkTarget(tx: Tx, caller: Caller, id: string, action: ManageAction): Promise<MemberWithRoles> {
  const current = await recheckCaller(tx, caller, action);
  const target = await findTarget(tx, current, id);
  assertCanManage(current, target, action);
  return target;
}

/** The household's roles among these ids. Compare with `assertAllFound` before writing. */
async function findRoles(tx: Tx, householdId: string, roleIds: string[]): Promise<HouseholdRole[]> {
  return tx.role.findMany({
    where: { id: { in: roleIds }, householdId },
    select: { id: true, name: true, permissions: true },
  });
}

function assertAllFound(roles: HouseholdRole[], roleIds: string[]): void {
  if (roles.length !== roleIds.length) {
    throw new ApiError("VALIDATION_ERROR", "One of these roles does not exist in your household.");
  }
}

/** Names are unique in a household, removed people included. The database's constraint backs this up under a race. */
async function assertNameFree(tx: Tx, householdId: string, displayName: string, exceptId?: string): Promise<void> {
  const holder = await tx.member.findUnique({
    where: { householdId_displayName: { householdId, displayName } },
    select: { id: true, removedAt: true },
  });
  if (!holder || holder.id === exceptId) return;
  throw new ApiError(
    "CONFLICT",
    holder.removedAt
      ? "A removed person has that name. Restore them, or use another name."
      : "Someone in your household already has that name.",
  );
}

// ---- Writing ----
// The database and the user pool can fail separately, so each write has an order that is safe to stop in and safe to
// repeat. The user pool is never called inside a transaction: a transaction can be retried, and would stay open.

/**
 * Create a person, then their sign-in. If the sign-in fails they stay listed without one, and `setUpSignIn` finishes
 * the job. The error says so, because adding them again would only answer that the name is in use.
 */
export async function addMember(deps: TeamDeps, caller: Caller, input: CreateMemberRequest): Promise<CredentialsResponse> {
  const { displayName, username, email } = input;
  const check = async (tx: Tx) => {
    const current = await recheckCaller(tx, caller, "add");
    const roles = await findRoles(tx, current.householdId, input.roleIds);
    if (!canAssign(current.permissions, roles)) throw new ApiError("FORBIDDEN", REFUSALS["grant-not-held"]);
    assertAllFound(roles, input.roleIds);
    await assertNameFree(tx, current.householdId, displayName);
    return { householdId: current.householdId, roleIds: roles.map((role) => role.id) };
  };

  // Once before asking the user pool, so a removed person's name is answered with Restore rather than "username
  // taken", and again in the transaction that writes.
  await serializable(deps.prisma, check);
  await assertAccountAvailable(deps.accounts, { username, email });
  const member = await serializable(deps.prisma, async (tx) => {
    const { householdId, roleIds } = await check(tx);
    const { id } = await createMember(tx, { householdId, displayName, roleIds });
    return (await findMember(tx, id))!;
  });

  try {
    return await createSignIn(deps, member, { username, email });
  } catch (error) {
    if (error instanceof AccountError) throw new ApiError("CONFLICT", `${ADDED_WITHOUT_SIGN_IN} ${error.message}`);
    throw new ApiError("INTERNAL_ERROR", ADDED_WITHOUT_SIGN_IN, undefined, { cause: error });
  }
}

/** Set up sign-in for someone who has none. */
export async function setUpSignIn(deps: TeamDeps, caller: Caller, id: string, input: SetUpSignInRequest): Promise<CredentialsResponse> {
  const target = await serializable(deps.prisma, (tx) => checkTarget(tx, caller, id, "set-up-sign-in"));
  return createSignIn(deps, target, input);
}

/** The password exists only in this result, so nothing is looked up after `setUpAccount`: a failure there would lose it. */
async function createSignIn(deps: TeamDeps, member: MemberWithRoles, input: SetUpSignInRequest): Promise<CredentialsResponse> {
  const { username, email } = input;
  const { password } = await setUpAccount(deps.accounts, { memberId: member.id, username, email });
  return { member: toTeamMember(member, { username }), username, password };
}

export async function renameMember(deps: TeamDeps, caller: Caller, id: string, displayName: string): Promise<TeamMember> {
  const renamed = await serializable(deps.prisma, async (tx) => {
    const target = await checkTarget(tx, caller, id, "rename");
    await assertNameFree(tx, target.householdId, displayName, target.id);
    await tx.member.update({ where: { id: target.id }, data: { displayName } });
    return { ...target, displayName };
  });
  return withAccount(deps, renamed);
}

export async function setMemberUsername(deps: TeamDeps, caller: Caller, id: string, username: string): Promise<TeamMember> {
  const target = await serializable(deps.prisma, (tx) => checkTarget(tx, caller, id, "set-username"));
  await changeUsername(deps.accounts, target.id, username);
  return toTeamMember(target, { username });
}

/** Replace a person's roles. Only the roles they don't hold yet count as given by the caller. */
export async function assignRoles(deps: TeamDeps, caller: Caller, id: string, roleIds: string[]): Promise<TeamMember> {
  const changed = await serializable(deps.prisma, async (tx) => {
    const current = await recheckCaller(tx, caller, "assign-roles");
    const target = await findTarget(tx, current, id);
    const roles = await findRoles(tx, current.householdId, roleIds);
    const held = new Set(target.roles.map((role) => role.id));
    const added = roles.filter((role) => !held.has(role.id));
    assertCanManage(current, target, "assign-roles", added);
    assertAllFound(roles, roleIds);

    await tx.memberRole.deleteMany({ where: { memberId: target.id, roleId: { notIn: roles.map((role) => role.id) } } });
    await tx.memberRole.createMany({ data: added.map((role) => ({ memberId: target.id, roleId: role.id })) });
    return (await findMember(tx, target.id))!;
  });
  return withAccount(deps, changed);
}

/** Their apps are disconnected first, in the same transaction as the checks, so a Cognito failure can't leave one connected. */
export async function resetMemberPassword(deps: TeamDeps, caller: Caller, id: string): Promise<CredentialsResponse> {
  const target = await serializable(deps.prisma, async (tx) => {
    const checked = await checkTarget(tx, caller, id, "reset-password");
    await disconnectAllApps(tx, checked.id);
    return checked;
  });
  const { username, password } = await resetPassword(deps.accounts, target.id);
  return { member: toTeamMember(target, { username }), username, password };
}

/**
 * Remove a person. `removedAt` comes first: it blocks the API and new tokens at once, even if disabling the account
 * then fails. Repeating the call keeps the original date and disables the account again. Their apps are disconnected in
 * the same transaction, and stay so when they are restored.
 */
export async function removeMember(deps: TeamDeps, caller: Caller, id: string): Promise<TeamMember> {
  const removed = await serializable(deps.prisma, async (tx) => {
    const target = await checkTarget(tx, caller, id, "remove");
    await disconnectAllApps(tx, target.id);
    if (target.removedAt) return target;
    const removedAt = new Date();
    await tx.member.update({ where: { id: target.id }, data: { removedAt } });
    return { ...target, removedAt };
  });
  await disableAccount(deps.accounts, removed.id);
  // After restoring, they connect them again themselves. Each failure is logged and doesn't undo the removal.
  await disconnectAllMailboxes(deps, removed.id);
  return withAccount(deps, removed);
}

/** Undo a removal. The account is enabled first, so a failure leaves the person removed and the call can be repeated. */
export async function restoreMember(deps: TeamDeps, caller: Caller, id: string): Promise<TeamMember> {
  const target = await serializable(deps.prisma, (tx) => checkTarget(tx, caller, id, "restore"));
  if (!target.removedAt) return withAccount(deps, target);

  await enableAccount(deps.accounts, target.id);
  // Checked again: the caller may have lost access while the account was being enabled.
  const restored = await serializable(deps.prisma, async (tx) => {
    const current = await checkTarget(tx, caller, id, "restore");
    await tx.member.update({ where: { id: current.id }, data: { removedAt: null } });
    return { ...current, removedAt: null };
  });
  return withAccount(deps, restored);
}
