import { isTimeZone, STARTER_ROLES } from "@maple/schema";

/** A Cognito account. `username` is the generated UUID nobody types; people sign in with preferred_username or email. */
export type CognitoUser = { username: string; sub: string; preferredUsername: string | null };

/** The identity provider's user pool: Cognito, or the in-memory fake. */
export interface AccountStore {
  findByPreferredUsername(username: string): Promise<CognitoUser | null>;
  findByEmail(email: string): Promise<CognitoUser | null>;
  findBySub(sub: string): Promise<CognitoUser | null>;
  /** Every account, following Cognito's pagination. */
  list(): Promise<CognitoUser[]>;
  /** AdminCreateUser with a UUID username, no welcome message, and the email (verified) if given. */
  createUser(input: { email?: string }): Promise<CognitoUser>;
  /** AdminSetUserPassword, permanent: confirms the account so preferred_username can be set. */
  setPermanentPassword(username: string, password: string): Promise<void>;
  setAttributes(username: string, attributes: Record<string, string>): Promise<void>;
  disable(username: string): Promise<void>;
  enable(username: string): Promise<void>;
  signOutEverywhere(username: string): Promise<void>;
}

/** IdentityLink: the only place a provider's user id (the `sub`) meets a member. */
export interface LinkStore {
  findLink(sub: string): Promise<{ memberId: string } | null>;
  findLinkByMember(memberId: string): Promise<{ providerUserId: string } | null>;
  /** Member id to sub, for the members that have an account. */
  linksForMembers(memberIds: readonly string[]): Promise<Map<string, string>>;
  /** Refuses a member who already has a link (`has-account`), and a sub that is already linked (any other error). */
  createLink(sub: string, memberId: string): Promise<void>;
}

export type Accounts = { store: AccountStore; links: LinkStore; generatePassword(): string };

export type AccountErrorCode = "username-taken" | "email-taken" | "has-account" | "no-account";

/** A refusal with a message that is safe to show people: no password, no Cognito id. */
export class AccountError extends Error {
  constructor(
    readonly code: AccountErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "AccountError";
  }
}

export const usernameTaken = () => new AccountError("username-taken", "That username is already taken.");
export const emailTaken = () => new AccountError("email-taken", "That email is already used by another account.");

export const hasAccount = () => new AccountError("has-account", "This person already has an account.");

async function isLinked(a: Accounts, user: CognitoUser | null): Promise<boolean> {
  return user !== null && (await a.links.findLink(user.sub)) !== null;
}

/** Refuse a username or email that belongs to a linked account. Unlinked accounts can be adopted, so they pass. */
export async function assertAccountAvailable(a: Accounts, input: { username: string; email?: string }): Promise<void> {
  if (await isLinked(a, await a.store.findByPreferredUsername(input.username.toLowerCase()))) throw usernameTaken();
  if (input.email && (await isLinked(a, await a.store.findByEmail(input.email.toLowerCase())))) throw emailTaken();
}

/**
 * Give a member a Cognito account and link it. Safe to retry after any step fails: an unlinked account that already
 * has the username (or the email) is adopted with a new password, and the username is set last, so a failure in
 * between leaves an account only the email finds. A retry without an email after the username step failed leaves one
 * orphan account; it cannot sign in, because an unlinked account is refused. Two set-ups at once for one member leave
 * the same kind of orphan: `createLink` lets one through and refuses the other.
 *
 * An adopted account may be disabled and may have open sessions. Its old password goes first, then it is enabled and
 * its old sessions end, all before the link: until the link exists the account is refused, and once it exists the old
 * password and the old refresh tokens don't work. Signing out everywhere does not clear the hosted page's session
 * cookie, so a browser that still has one may get in without the new password. Enabled before signing out, so this
 * never asks Cognito to sign out a disabled account.
 */
export async function setUpAccount(
  a: Accounts,
  input: { memberId: string; username: string; email?: string },
): Promise<{ password: string }> {
  const username = input.username.toLowerCase();
  const email = input.email?.toLowerCase();
  if (await a.links.findLinkByMember(input.memberId)) {
    throw hasAccount();
  }

  const byUsername = await a.store.findByPreferredUsername(username);
  const byEmail = email ? await a.store.findByEmail(email) : null;
  if (byUsername && byEmail && byUsername.sub !== byEmail.sub) throw emailTaken();
  if (await isLinked(a, byUsername)) throw usernameTaken();
  if (await isLinked(a, byEmail)) throw emailTaken();

  const adopted = byUsername ?? byEmail;
  const user = adopted ?? (await a.store.createUser(email ? { email } : {}));
  const password = a.generatePassword();
  await a.store.setPermanentPassword(user.username, password);
  if (adopted) {
    await a.store.enable(user.username);
    await a.store.signOutEverywhere(user.username);
  }
  // An adopted account may not have this email yet. Without one given, an old email stays as it is.
  if (email && !byEmail && byUsername) {
    await a.store.setAttributes(user.username, { email, email_verified: "true" });
  }
  await a.store.setAttributes(user.username, { preferred_username: username });
  await a.links.createLink(user.sub, input.memberId);
  return { password };
}

async function accountOf(a: Accounts, memberId: string): Promise<CognitoUser | null> {
  const link = await a.links.findLinkByMember(memberId);
  return link ? a.store.findBySub(link.providerUserId) : null;
}

async function requireAccount(a: Accounts, memberId: string): Promise<CognitoUser> {
  const user = await accountOf(a, memberId);
  if (!user) throw new AccountError("no-account", "This person has no account.");
  return user;
}

/** Change the username a member signs in with. Their account, sub and member stay the same. */
export async function changeUsername(a: Accounts, memberId: string, username: string): Promise<void> {
  const user = await requireAccount(a, memberId);
  const next = username.toLowerCase();
  if (user.preferredUsername === next) return;
  if (await a.store.findByPreferredUsername(next)) throw usernameTaken();
  await a.store.setAttributes(user.username, { preferred_username: next });
}

/** Set a new permanent password, then end every session. The old password is gone first, so no one is left signed in with it. */
export async function resetPassword(a: Accounts, memberId: string): Promise<{ username: string; password: string }> {
  const user = await requireAccount(a, memberId);
  if (!user.preferredUsername) throw new AccountError("no-account", "This person has no account.");
  const password = a.generatePassword();
  await a.store.setPermanentPassword(user.username, password);
  await a.store.signOutEverywhere(user.username);
  return { username: user.preferredUsername, password };
}

/** Block sign-in, then end every session. A member with no account: does nothing. */
export async function disableAccount(a: Accounts, memberId: string): Promise<void> {
  const user = await accountOf(a, memberId);
  if (!user) return;
  await a.store.disable(user.username);
  await a.store.signOutEverywhere(user.username);
}

/** Allow sign-in again. A member with no account: does nothing. */
export async function enableAccount(a: Accounts, memberId: string): Promise<void> {
  const user = await accountOf(a, memberId);
  if (user) await a.store.enable(user.username);
}

/** The household and member operations `addMember` needs, beside the account stores. */
export interface MemberDeps {
  /** Whether this household has a removed member with this display name. */
  isRemoved(householdId: string, displayName: string): Promise<boolean>;
  /** Whether the household has a role with this name. */
  roleExists(householdId: string, roleName: string): Promise<boolean>;
  /** An existing household, or a new one created together with its starter roles in one transaction. */
  findOrCreateHousehold(input: HouseholdChoice): Promise<string>;
  findOrCreateMember(input: { householdId: string; displayName: string; roleName: string }): Promise<string>;
}

/** An existing household, or the name and checked zone of a new one. */
export type HouseholdChoice = { householdId: string } | { newHousehold: string; timeZone: string };

export type AddMemberInput = {
  householdId?: string;
  newHousehold?: string;
  /** IANA zone for a new household, such as America/Detroit. Required with `newHousehold`, refused with `householdId`. */
  timeZone?: string;
  name: string;
  roleName: string;
  username: string;
  email?: string;
};

/**
 * Create a member, their Cognito account and the IdentityLink between them (the add-member script). Safe to re-run:
 * an existing username gets a missing member or link repaired and nothing else.
 * Returns the password only when it created the account.
 */
export async function addMember(
  a: Accounts,
  m: MemberDeps,
  input: AddMemberInput,
): Promise<{ memberId: string; password?: string; repaired: boolean }> {
  const { householdId: existingHousehold, newHousehold, timeZone } = input;
  if (!existingHousehold === !newHousehold) throw new Error("Give exactly one of --household or --new-household");
  let household: HouseholdChoice;
  if (existingHousehold) {
    if (timeZone !== undefined) throw new Error("--time-zone is only for --new-household: an existing household keeps its own");
    household = { householdId: existingHousehold };
  } else if (newHousehold) {
    if (!Object.hasOwn(STARTER_ROLES, input.roleName)) {
      throw new Error(`A new household starts with the roles ${Object.keys(STARTER_ROLES).join(", ")}, not ${input.roleName}`);
    }
    // Asked for even when re-running for an existing username, which then creates nothing: the line stays the same.
    if (timeZone === undefined) throw new Error("A new household needs --time-zone, such as America/Detroit");
    if (!isTimeZone(timeZone)) throw new Error(`${timeZone} is not a time zone; use a name such as America/Detroit`);
    household = { newHousehold, timeZone };
  } else {
    // Unreachable after the first check; it lets the compiler see `household` is always set.
    throw new Error("Give exactly one of --household or --new-household");
  }
  const username = input.username.toLowerCase();
  const email = input.email?.toLowerCase();

  // Every check before any write.
  const existing = await a.store.findByPreferredUsername(username);
  if (email) {
    const byEmail = await a.store.findByEmail(email);
    // Another account's email, or a linked one, is taken. An unlinked account with no username (left by an
    // earlier failed run) falls through to be adopted by setUpAccount.
    if (byEmail && byEmail.sub !== existing?.sub && (existing || (await isLinked(a, byEmail)))) throw emailTaken();
  }
  // A linked account is done: create nothing, even if the name or household given differ.
  const existingLink = existing ? await a.links.findLink(existing.sub) : null;
  if (existingLink) return { memberId: existingLink.memberId, repaired: false };

  const householdId = await m.findOrCreateHousehold(household);
  // A removed person's sign-in is always refused, so an account for them would be useless.
  if (await m.isRemoved(householdId, input.name)) {
    throw new Error(`${input.name} was removed from this household. Restore them instead of adding them again.`);
  }
  if (!(await m.roleExists(householdId, input.roleName))) {
    throw new Error(`There is no role named ${input.roleName} in this household`);
  }
  const memberId = await m.findOrCreateMember({ householdId, displayName: input.name, roleName: input.roleName });

  if (existing) {
    // Only the link is missing; keep the password.
    if (await a.links.findLinkByMember(memberId)) throw new AccountError("has-account", `${input.name} already has an account.`);
    await a.links.createLink(existing.sub, memberId);
    return { memberId, repaired: true };
  }
  const { password } = await setUpAccount(a, { memberId, username, email });
  return { memberId, password, repaired: false };
}

/** Change the username someone signs in with, by their current one (the set-username script). */
export async function setUsername(a: Accounts, input: { from: string; to: string }): Promise<void> {
  const to = input.to.toLowerCase();
  const user = await a.store.findByPreferredUsername(input.from.toLowerCase());
  if (!user) throw new AccountError("no-account", `There is no account with username ${input.from}.`);
  if (await a.store.findByPreferredUsername(to)) throw usernameTaken();
  await a.store.setAttributes(user.username, { preferred_username: to });
}
