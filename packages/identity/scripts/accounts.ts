import { STARTER_ROLES } from "@maple/schema";

/** A Cognito account. `username` is the generated UUID nobody types; people sign in with preferred_username or email. */
export type CognitoUser = { username: string; sub: string };

/** The Cognito and database operations the account scripts need. */
export interface AccountDeps {
  findByPreferredUsername(username: string): Promise<CognitoUser | null>;
  findByEmail(email: string): Promise<CognitoUser | null>;
  /** AdminCreateUser with a UUID username, no welcome message, and the email (verified) if given. */
  createUser(input: { email?: string }): Promise<CognitoUser>;
  /** AdminSetUserPassword, permanent: confirms the account so preferred_username can be set. */
  setPermanentPassword(username: string, password: string): Promise<void>;
  setAttributes(username: string, attributes: Record<string, string>): Promise<void>;
  /** Whether the household has a role with this name. */
  roleExists(householdId: string, roleName: string): Promise<boolean>;
  /** An existing household, or a new one created together with its starter roles in one transaction. */
  findOrCreateHousehold(input: { householdId?: string; newHousehold?: string }): Promise<string>;
  findOrCreateMember(input: { householdId: string; displayName: string; roleName: string }): Promise<string>;
  findLink(sub: string): Promise<{ memberId: string } | null>;
  findLinkByMember(memberId: string): Promise<{ providerUserId: string } | null>;
  createLink(sub: string, memberId: string): Promise<void>;
  generatePassword(): string;
}

export type AddMemberInput = {
  householdId?: string;
  newHousehold?: string;
  name: string;
  roleName: string;
  username: string;
  email?: string;
};

/**
 * Create a member, their Cognito account and the IdentityLink between them. Safe to re-run:
 * an existing username gets a missing member or link repaired and nothing else.
 * Returns the password only when it created the account.
 */
export async function addMember(
  deps: AccountDeps,
  input: AddMemberInput,
): Promise<{ memberId: string; password?: string; repaired: boolean }> {
  if (!input.householdId === !input.newHousehold) throw new Error("Give exactly one of --household or --new-household");
  if (input.newHousehold && !Object.hasOwn(STARTER_ROLES, input.roleName)) {
    throw new Error(`A new household starts with the roles ${Object.keys(STARTER_ROLES).join(", ")}, not ${input.roleName}`);
  }
  const username = input.username.toLowerCase();
  const email = input.email?.toLowerCase();

  // Every check before any write.
  const existing = await deps.findByPreferredUsername(username);
  if (email) {
    const byEmail = await deps.findByEmail(email);
    if (byEmail && byEmail.username !== existing?.username) throw new Error(`That email already used by another account`);
  }
  // A linked account is done: create nothing, even if the name or household given differ.
  const existingLink = existing ? await deps.findLink(existing.sub) : null;
  if (existingLink) return { memberId: existingLink.memberId, repaired: false };

  const householdId = await deps.findOrCreateHousehold(input);
  if (!(await deps.roleExists(householdId, input.roleName))) {
    throw new Error(`There is no role named ${input.roleName} in this household`);
  }
  const memberId = await deps.findOrCreateMember({ householdId, displayName: input.name, roleName: input.roleName });
  if (await deps.findLinkByMember(memberId)) throw new Error(`${input.name} already has an account`);

  if (existing) {
    await deps.createLink(existing.sub, memberId);
    return { memberId, repaired: true };
  }

  const user = await deps.createUser(email ? { email } : {});
  const password = deps.generatePassword();
  await deps.setPermanentPassword(user.username, password);
  await deps.setAttributes(user.username, { preferred_username: username });
  await deps.createLink(user.sub, memberId);
  return { memberId, password, repaired: false };
}

/** Change the username someone signs in with. Their account, sub and member stay the same. */
export async function setUsername(deps: AccountDeps, input: { from: string; to: string }): Promise<void> {
  const to = input.to.toLowerCase();
  const user = await deps.findByPreferredUsername(input.from.toLowerCase());
  if (!user) throw new Error(`There is no account with username ${input.from}`);
  if (await deps.findByPreferredUsername(to)) throw new Error(`Username ${to} is already taken`);
  await deps.setAttributes(user.username, { preferred_username: to });
}
