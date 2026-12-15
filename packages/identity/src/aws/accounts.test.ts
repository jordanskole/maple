import { PLACEHOLDER_HOUSEHOLD } from "@maple/schema";
import { CognitoIdentityProviderClient } from "@aws-sdk/client-cognito-identity-provider";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  addMember,
  assertAccountAvailable,
  changeUsername,
  disableAccount,
  enableAccount,
  resetPassword,
  setUpAccount,
  setUsername,
  type AccountStore,
  type Accounts,
  type MemberDeps,
} from "./accounts.js";
import { cognitoAccountStore } from "./cognito-accounts.js";
import { memoryAccountStore, memoryLinkStore } from "./memory-accounts.js";

function fakes() {
  const calls: string[] = [];
  const passwords: string[] = [];
  const failures = new Set<string>();
  const real = memoryAccountStore();
  // Record every store call, and fail a named one once.
  const store = new Proxy(real, {
    get: (target, name: string) => async (...args: never[]) => {
      calls.push(name);
      if (name === "setPermanentPassword") passwords.push(String(args[1]));
      if (failures.delete(name)) throw new Error(`${name} failed`);
      return (target[name as keyof AccountStore] as (...a: never[]) => Promise<unknown>)(...args);
    },
  });
  const links = memoryLinkStore();
  const createLink = links.createLink;
  links.createLink = async (...args) => {
    calls.push("createLink");
    if (failures.delete("createLink")) throw new Error("createLink failed");
    return createLink(...args);
  };
  const accounts: Accounts = { store, links, generatePassword: () => "Generated-Pass-1" };

  const households = new Map<string, string>([[PLACEHOLDER_HOUSEHOLD.id, PLACEHOLDER_HOUSEHOLD.name]]);
  const zones = new Map<string, string>();
  const roleNames = new Map<string, string[]>([[PLACEHOLDER_HOUSEHOLD.id, ["parent", "kid"]]]);
  const members: { id: string; householdId: string; displayName: string; roleName: string }[] = [];
  let next = 0;
  const id = () => `00000000-0000-7000-8000-${String(++next).padStart(12, "0")}`;
  const removed = new Set<string>();
  const memberDeps: MemberDeps = {
    isRemoved: async (householdId, displayName) => removed.has(`${householdId}/${displayName}`),
    roleExists: async (householdId, name) => (roleNames.get(householdId) ?? []).includes(name),
    findOrCreateHousehold: async (choice) => {
      if ("householdId" in choice) {
        if (!households.has(choice.householdId)) throw new Error("no such household");
        return choice.householdId;
      }
      const created = id();
      households.set(created, choice.newHousehold);
      zones.set(created, choice.timeZone);
      roleNames.set(created, ["parent", "kid"]);
      return created;
    },
    findOrCreateMember: async ({ householdId, displayName, roleName }) => {
      const found = members.find((m) => m.householdId === householdId && m.displayName === displayName);
      if (found) return found.id;
      const member = { id: id(), householdId, displayName, roleName };
      members.push(member);
      return member.id;
    },
  };
  return {
    accounts, memberDeps, pool: real, calls, passwords, failures, members, households, zones, removed, users: () => real.list(),
  };
}
const parentInput = { householdId: PLACEHOLDER_HOUSEHOLD.id, name: "Parent A", roleName: "parent", username: "parent-a" };
const MEMBER = "00000000-0000-7000-8000-0000000000aa";

describe("addMember", () => {
  it("creates the member, the Cognito account and the link to its sub", async () => {
    const { accounts, memberDeps, users, members, passwords } = fakes();
    const result = await addMember(accounts, memberDeps, { ...parentInput, email: "a@example.com" });
    const [user] = await users();
    expect(await users()).toHaveLength(1);
    expect(members).toHaveLength(1);
    expect(user).toMatchObject({ preferredUsername: "parent-a" });
    expect(await accounts.store.findByEmail("a@example.com")).toEqual(user);
    expect(await accounts.links.findLink(user!.sub)).toEqual({ memberId: result.memberId });
    expect(result).toMatchObject({ password: "Generated-Pass-1", repaired: false });
    expect(passwords).toEqual(["Generated-Pass-1"]);
  });

  it("refuses a removed person's name before creating anything", async () => {
    const { accounts, memberDeps, users, members, removed, calls } = fakes();
    removed.add(`${PLACEHOLDER_HOUSEHOLD.id}/Parent A`);
    await expect(addMember(accounts, memberDeps, parentInput)).rejects.toThrow(/removed.*restore/i);
    expect(await users()).toHaveLength(0);
    expect(members).toHaveLength(0);
    expect(calls).not.toContain("createUser");
  });

  it("repairs a missing link for an existing username without creating anything else, then does nothing", async () => {
    const { accounts, memberDeps, users, members } = fakes();
    await addMember(accounts, memberDeps, parentInput);
    const [user] = await users();
    // The link goes missing: a fresh link store over the same user pool.
    const lost: Accounts = { ...accounts, links: memoryLinkStore() };

    const repaired = await addMember(lost, memberDeps, parentInput);
    expect(repaired).toEqual({ memberId: members[0]!.id, repaired: true });
    expect(await users()).toHaveLength(1);
    expect(members).toHaveLength(1);
    expect(await lost.links.findLink(user!.sub)).toEqual({ memberId: members[0]!.id });

    const again = await addMember(lost, memberDeps, parentInput);
    expect(again).toEqual({ memberId: members[0]!.id, repaired: false });
  });

  it("refuses an email another account already uses, writing nothing", async () => {
    const { accounts, memberDeps, users, members } = fakes();
    await addMember(accounts, memberDeps, { ...parentInput, email: "a@example.com" });
    await expect(
      addMember(accounts, memberDeps, { ...parentInput, name: "Parent B", username: "parent-b", email: "a@example.com" }),
    ).rejects.toThrow(/email is already used/);
    expect(await users()).toHaveLength(1);
    expect(members).toHaveLength(1);
  });

  it("a new household needs a time zone, and gets the one given", async () => {
    const { accounts, memberDeps, households, zones, users, members } = fakes();
    const input = { name: "Parent A", roleName: "parent", username: "parent-a", newHousehold: "Home" };
    await expect(addMember(accounts, memberDeps, input)).rejects.toThrow(/--time-zone/);
    expect(households.size).toBe(1);
    expect(await users()).toHaveLength(0);
    expect(members).toHaveLength(0);
    await addMember(accounts, memberDeps, { ...input, timeZone: "America/Chicago" });
    expect(zones.get([...households.keys()].at(-1)!)).toBe("America/Chicago");
  });

  it("a time zone with --household is refused, since the household already has its own", async () => {
    const { accounts, memberDeps, users, members } = fakes();
    await expect(addMember(accounts, memberDeps, { ...parentInput, timeZone: "America/Chicago" })).rejects.toThrow(
      /--time-zone/,
    );
    expect(await users()).toHaveLength(0);
    expect(members).toHaveLength(0);
  });

  it("a time zone that is not one creates nothing", async () => {
    const { accounts, memberDeps, households, users, members } = fakes();
    const input = { name: "Parent A", roleName: "parent", username: "parent-a", newHousehold: "Home", timeZone: "Mars/Base" };
    await expect(addMember(accounts, memberDeps, input)).rejects.toThrow(/Mars\/Base/);
    expect(households.size).toBe(1);
    expect(await users()).toHaveLength(0);
    expect(members).toHaveLength(0);
  });

  it("a role name that is not a starter role with --new-household creates nothing", async () => {
    const { accounts, memberDeps, households, users, members } = fakes();
    const input = { name: "Parent A", roleName: "parnet", username: "parent-a", newHousehold: "Home" };
    await expect(addMember(accounts, memberDeps, input)).rejects.toThrow(/parnet/);
    expect(households.size).toBe(1);
    expect(await users()).toHaveLength(0);
    expect(members).toHaveLength(0);
  });

  it("an unknown role in an existing household creates no member or account", async () => {
    const { accounts, memberDeps, users, members } = fakes();
    await expect(addMember(accounts, memberDeps, { ...parentInput, roleName: "nope" })).rejects.toThrow(
      "There is no role named nope in this household",
    );
    expect(await users()).toHaveLength(0);
    expect(members).toHaveLength(0);
  });

  it("re-run with --new-household creates no second household or member", async () => {
    const { accounts, memberDeps, members, households, users } = fakes();
    const input = { name: "Parent A", roleName: "parent", username: "parent-a", newHousehold: "Home", timeZone: "America/Detroit" };
    const first = await addMember(accounts, memberDeps, input);
    const again = await addMember(accounts, memberDeps, input);
    expect(again).toEqual({ memberId: first.memberId, repaired: false });
    expect(households.size).toBe(2);
    expect(members).toHaveLength(1);
    expect(await users()).toHaveLength(1);
  });

  it("re-run for a linked username with a different name creates no member and returns the linked one", async () => {
    const { accounts, memberDeps, members } = fakes();
    const first = await addMember(accounts, memberDeps, parentInput);
    const again = await addMember(accounts, memberDeps, { ...parentInput, name: "Parent Typo" });
    expect(again).toEqual({ memberId: first.memberId, repaired: false });
    expect(members).toHaveLength(1);
  });

  it("refuses a second account for a member who already has one", async () => {
    const { accounts, memberDeps, users } = fakes();
    await addMember(accounts, memberDeps, parentInput);
    await expect(addMember(accounts, memberDeps, { ...parentInput, username: "parent-a-typo" })).rejects.toThrow(
      /already has an account/,
    );
    expect(await users()).toHaveLength(1);
  });
});

describe("setUsername", () => {
  it("changes the preferred_username people sign in with", async () => {
    const { accounts, memberDeps } = fakes();
    await addMember(accounts, memberDeps, parentInput);
    await setUsername(accounts, { from: "parent-a", to: "mom" });
    expect(await accounts.store.findByPreferredUsername("mom")).not.toBeNull();
    expect(await accounts.store.findByPreferredUsername("parent-a")).toBeNull();
  });

  it("refuses an unknown username", async () => {
    const { accounts } = fakes();
    await expect(setUsername(accounts, { from: "nobody", to: "x" })).rejects.toThrow(/no account/);
  });

  it("refuses a username someone else has", async () => {
    const { accounts, memberDeps } = fakes();
    await addMember(accounts, memberDeps, parentInput);
    await addMember(accounts, memberDeps, { ...parentInput, name: "Parent B", username: "parent-b" });
    await expect(setUsername(accounts, { from: "parent-a", to: "parent-b" })).rejects.toThrow(/already taken/);
  });
});

describe("addMember retry after a partial failure", () => {
  it.each(["setPermanentPassword", "setAttributes", "createLink"])(
    "with an email succeeds on re-run after %s fails once, with one account and one link",
    async (step) => {
      const { accounts, memberDeps, failures, users, members } = fakes();
      const input = { ...parentInput, email: "a@example.com" };
      failures.add(step);
      await expect(addMember(accounts, memberDeps, input)).rejects.toThrow(`${step} failed`);
      const result = await addMember(accounts, memberDeps, input);
      const all = await users();
      expect(all).toHaveLength(1);
      expect(all[0]!.preferredUsername).toBe("parent-a");
      expect(members).toHaveLength(1);
      expect(await accounts.links.findLink(all[0]!.sub)).toEqual({ memberId: result.memberId });
    },
  );

  it("still refuses an email that belongs to a different account than the username", async () => {
    const { accounts, memberDeps } = fakes();
    const other = await accounts.store.createUser({ email: "a@example.com" });
    await accounts.store.setPermanentPassword(other.username, "Old-Pass-1");
    await accounts.store.setAttributes(other.username, { preferred_username: "someone" });
    const mine = await accounts.store.createUser({});
    await accounts.store.setPermanentPassword(mine.username, "Old-Pass-1");
    await accounts.store.setAttributes(mine.username, { preferred_username: "parent-a" });
    await expect(addMember(accounts, memberDeps, { ...parentInput, email: "a@example.com" })).rejects.toMatchObject({
      code: "email-taken",
    });
  });
});

describe("setUpAccount", () => {
  it("sets the username last", async () => {
    const { accounts, calls } = fakes();
    await setUpAccount(accounts, { memberId: MEMBER, username: "Parent-A" });
    expect(calls.filter((c) => ["createUser", "setPermanentPassword", "setAttributes", "createLink"].includes(c))).toEqual([
      "createUser",
      "setPermanentPassword",
      "setAttributes",
      "createLink",
    ]);
  });

  it.each(["setPermanentPassword", "setAttributes", "createLink"])(
    "succeeds on retry after %s fails once, with one account",
    async (step) => {
      const { accounts, failures, users } = fakes();
      const input = { memberId: MEMBER, username: "parent-a", email: "a@example.com" };
      failures.add(step);
      await expect(setUpAccount(accounts, input)).rejects.toThrow(`${step} failed`);
      await expect(setUpAccount(accounts, input)).resolves.toEqual({ password: "Generated-Pass-1" });
      const all = await users();
      expect(all).toHaveLength(1);
      expect(all[0]!.preferredUsername).toBe("parent-a");
      expect(await accounts.links.findLinkByMember(MEMBER)).toEqual({ providerUserId: all[0]!.sub });
    },
  );

  it("adopts an unlinked account with the same username and sets a new password", async () => {
    const { accounts, passwords, users } = fakes();
    const orphan = await accounts.store.createUser({});
    await accounts.store.setPermanentPassword(orphan.username, "Old-Pass-1");
    await accounts.store.setAttributes(orphan.username, { preferred_username: "parent-a" });
    await setUpAccount(accounts, { memberId: MEMBER, username: "parent-a" });
    expect(await users()).toHaveLength(1);
    expect(passwords.at(-1)).toBe("Generated-Pass-1");
    expect(await accounts.links.findLink(orphan.sub)).toEqual({ memberId: MEMBER });
  });

  it("adopting by username also sets the supplied email, so the person can be found by it", async () => {
    const { accounts, users } = fakes();
    const orphan = await accounts.store.createUser({});
    await accounts.store.setPermanentPassword(orphan.username, "Old-Pass-1");
    await accounts.store.setAttributes(orphan.username, { preferred_username: "parent-a" });
    await setUpAccount(accounts, { memberId: MEMBER, username: "parent-a", email: "New@Example.com" });
    expect(await users()).toHaveLength(1);
    expect(await accounts.store.findByEmail("new@example.com")).toMatchObject({ sub: orphan.sub });
  });

  it("adopting without an email leaves the account's old email alone", async () => {
    const { accounts } = fakes();
    const orphan = await accounts.store.createUser({ email: "old@example.com" });
    await accounts.store.setPermanentPassword(orphan.username, "Old-Pass-1");
    await accounts.store.setAttributes(orphan.username, { preferred_username: "parent-a" });
    await setUpAccount(accounts, { memberId: MEMBER, username: "parent-a" });
    expect(await accounts.store.findByEmail("old@example.com")).toMatchObject({ sub: orphan.sub });
  });

  it("a new account is not enabled or signed out: it has no past", async () => {
    const { accounts, calls } = fakes();
    await setUpAccount(accounts, { memberId: MEMBER, username: "parent-a", email: "a@example.com" });
    expect(calls).not.toContain("enable");
    expect(calls).not.toContain("signOutEverywhere");
  });

  it("refuses a username or email that belongs to a linked account", async () => {
    const { accounts, memberDeps, users } = fakes();
    await addMember(accounts, memberDeps, { ...parentInput, email: "a@example.com" });
    const other = "00000000-0000-7000-8000-0000000000bb";
    await expect(setUpAccount(accounts, { memberId: other, username: "parent-a" })).rejects.toMatchObject({
      code: "username-taken",
    });
    await expect(setUpAccount(accounts, { memberId: other, username: "other", email: "a@example.com" })).rejects.toMatchObject({
      code: "email-taken",
    });
    await expect(assertAccountAvailable(accounts, { username: "parent-a" })).rejects.toMatchObject({ code: "username-taken" });
    await expect(assertAccountAvailable(accounts, { username: "free", email: "a@example.com" })).rejects.toMatchObject({
      code: "email-taken",
    });
    await expect(assertAccountAvailable(accounts, { username: "free", email: "free@example.com" })).resolves.toBeUndefined();
    expect(await users()).toHaveLength(1);
  });

  it("refuses when username and email match two different accounts", async () => {
    const { accounts } = fakes();
    const byName = await accounts.store.createUser({});
    await accounts.store.setPermanentPassword(byName.username, "Old-Pass-1");
    await accounts.store.setAttributes(byName.username, { preferred_username: "parent-a" });
    await accounts.store.createUser({ email: "a@example.com" });
    await expect(
      setUpAccount(accounts, { memberId: MEMBER, username: "parent-a", email: "a@example.com" }),
    ).rejects.toMatchObject({ code: "email-taken" });
  });

  it("refuses a member who already has an account", async () => {
    const { accounts } = fakes();
    await setUpAccount(accounts, { memberId: MEMBER, username: "parent-a" });
    await expect(setUpAccount(accounts, { memberId: MEMBER, username: "other" })).rejects.toMatchObject({ code: "has-account" });
  });

  it("never puts the password in an error", async () => {
    const { accounts, failures } = fakes();
    failures.add("setAttributes");
    const error = await setUpAccount(accounts, { memberId: MEMBER, username: "parent-a" }).catch((e: unknown) => e);
    expect(String(error)).not.toContain("Generated-Pass-1");
  });
});

describe("setUpAccount adopting an account with a past", () => {
  const OLD = "Old-Pass-1";
  const NEW = "Generated-Pass-1";

  /** An unlinked account someone used before, with an open session. `disabled` as `disableAccount` would leave it. */
  async function withOldAccount(options: { username?: string; email?: string; disabled: boolean }) {
    const f = fakes();
    const old = await f.pool.createUser(options.email ? { email: options.email } : {});
    await f.pool.setPermanentPassword(old.username, OLD);
    if (options.username) await f.pool.setAttributes(old.username, { preferred_username: options.username });
    const login = (options.username ?? options.email)!;
    const session = (await f.pool.signIn(login, OLD))!;
    expect(await f.pool.sessionWorks(session)).toBe(true);
    if (options.disabled) await f.pool.disable(old.username);
    const isLinked = async () => (await f.accounts.links.findLink(old.sub)) !== null;
    return { ...f, old, login, session, isLinked };
  }

  const byUsername = { username: "parent-a" };
  const byEmail = { email: "a@example.com" };
  const input = { memberId: MEMBER, username: "parent-a", email: "a@example.com" };
  const cases = [
    { found: "username", account: byUsername, disabled: true },
    { found: "username", account: byUsername, disabled: false },
    { found: "email", account: byEmail, disabled: true },
    { found: "email", account: byEmail, disabled: false },
  ];

  it.each(cases)("found by $found, disabled: $disabled: only the new password signs in", async ({ account, disabled }) => {
    const { accounts, pool, calls, session, isLinked } = await withOldAccount({ ...account, disabled });
    await expect(setUpAccount(accounts, input)).resolves.toEqual({ password: NEW });
    // The other way round, the old password could open a new session in between.
    expect(calls.filter((c) => c === "setPermanentPassword" || c === "signOutEverywhere")).toEqual([
      "setPermanentPassword",
      "signOutEverywhere",
    ]);
    expect(await isLinked()).toBe(true);
    expect(await pool.signIn("parent-a", NEW)).not.toBeNull();
    expect(await pool.signIn("parent-a", OLD)).toBeNull();
    expect(await pool.sessionWorks(session)).toBe(false);
  });

  const steps = ["setPermanentPassword", "enable", "signOutEverywhere", "setAttributes", "createLink"];
  it.each(cases.flatMap((c) => steps.map((step) => ({ ...c, step }))))(
    "found by $found, disabled: $disabled, $step fails: no one can act as the person, and a retry finishes",
    async ({ account, disabled, step }) => {
      const { accounts, pool, failures, users, session, isLinked } = await withOldAccount({ ...account, disabled });
      failures.add(step);
      await expect(setUpAccount(accounts, input)).rejects.toThrow(`${step} failed`);
      // The trigger refuses an account with no link, so nothing can act as the person whatever state it is in.
      expect(await isLinked()).toBe(false);

      await expect(setUpAccount(accounts, input)).resolves.toEqual({ password: NEW });
      expect(await users()).toHaveLength(1);
      expect(await isLinked()).toBe(true);
      expect(await pool.signIn("parent-a", NEW)).not.toBeNull();
      expect(await pool.signIn("parent-a", OLD)).toBeNull();
      expect(await pool.sessionWorks(session)).toBe(false);
    },
  );

  it("gets its new username only once it is safe, because the add-member script links an account it finds by username as it is", async () => {
    for (const step of ["setPermanentPassword", "enable", "signOutEverywhere"]) {
      const { accounts, pool, failures } = await withOldAccount({ ...byEmail, disabled: true });
      failures.add(step);
      await expect(setUpAccount(accounts, input)).rejects.toThrow(`${step} failed`);
      expect(await pool.findByPreferredUsername("parent-a"), step).toBeNull();
    }
  });
});

describe("changeUsername", () => {
  it("changes the username, and to your own current username does nothing", async () => {
    const { accounts, calls } = fakes();
    await setUpAccount(accounts, { memberId: MEMBER, username: "parent-a" });
    await changeUsername(accounts, MEMBER, "Parent-A");
    expect(calls.filter((c) => c === "setAttributes")).toHaveLength(1);
    await changeUsername(accounts, MEMBER, "mom");
    expect(await accounts.store.findByPreferredUsername("mom")).not.toBeNull();
  });

  it("refuses a username someone else has, and a member with no account", async () => {
    const { accounts } = fakes();
    await setUpAccount(accounts, { memberId: MEMBER, username: "parent-a" });
    await setUpAccount(accounts, { memberId: "00000000-0000-7000-8000-0000000000bb", username: "parent-b" });
    await expect(changeUsername(accounts, MEMBER, "parent-b")).rejects.toMatchObject({ code: "username-taken" });
    await expect(changeUsername(accounts, "00000000-0000-7000-8000-0000000000cc", "x")).rejects.toMatchObject({
      code: "no-account",
    });
  });
});

describe("resetPassword, disableAccount, enableAccount", () => {
  it("resetPassword sets the password, then signs out everywhere", async () => {
    const { accounts, calls, passwords } = fakes();
    await setUpAccount(accounts, { memberId: MEMBER, username: "parent-a" });
    calls.length = 0;
    passwords.length = 0;
    expect(await resetPassword(accounts, MEMBER)).toEqual({ username: "parent-a", password: "Generated-Pass-1" });
    expect(calls.filter((c) => c === "setPermanentPassword" || c === "signOutEverywhere")).toEqual([
      "setPermanentPassword",
      "signOutEverywhere",
    ]);
    await expect(resetPassword(accounts, "00000000-0000-7000-8000-0000000000cc")).rejects.toMatchObject({ code: "no-account" });
  });

  it("disableAccount disables, then signs out everywhere; twice is fine", async () => {
    const { accounts, calls } = fakes();
    await setUpAccount(accounts, { memberId: MEMBER, username: "parent-a" });
    calls.length = 0;
    await disableAccount(accounts, MEMBER);
    await disableAccount(accounts, MEMBER);
    expect(calls.filter((c) => c === "disable" || c === "signOutEverywhere")).toEqual([
      "disable",
      "signOutEverywhere",
      "disable",
      "signOutEverywhere",
    ]);
  });

  it("disable and enable do nothing for a member with no account", async () => {
    const { accounts, calls } = fakes();
    await disableAccount(accounts, MEMBER);
    await enableAccount(accounts, MEMBER);
    expect(calls.filter((c) => ["disable", "enable", "signOutEverywhere"].includes(c))).toEqual([]);
  });

  it("enableAccount enables", async () => {
    const { accounts, calls } = fakes();
    await setUpAccount(accounts, { memberId: MEMBER, username: "parent-a" });
    await enableAccount(accounts, MEMBER);
    expect(calls).toContain("enable");
  });
});

describe("memoryLinkStore", () => {
  it("answers linksForMembers for the members that have a link", async () => {
    const links = memoryLinkStore();
    await links.createLink("sub-1", "member-1");
    await links.createLink("sub-2", "member-2");
    expect(await links.linksForMembers(["member-1", "member-3"])).toEqual(new Map([["member-1", "sub-1"]]));
  });
});

describe("memoryAccountStore is as strict as Cognito", () => {
  it("signs in with the current password only, by username or email, and not while disabled", async () => {
    const store = memoryAccountStore();
    const { username } = await store.createUser({ email: "a@example.com" });
    expect(await store.signIn("a@example.com", "Pass-1-Aa")).toBeNull(); // no password yet
    await store.setPermanentPassword(username, "Pass-1-Aa");
    await store.setAttributes(username, { preferred_username: "parent-a" });
    expect(await store.signIn("parent-a", "wrong")).toBeNull();
    expect(await store.signIn("nobody", "Pass-1-Aa")).toBeNull();
    expect(await store.signIn("a@example.com", "Pass-1-Aa")).not.toBeNull();
    const session = (await store.signIn("Parent-A", "Pass-1-Aa"))!;
    expect(await store.sessionWorks(session)).toBe(true);

    await store.disable(username);
    expect(await store.signIn("parent-a", "Pass-1-Aa")).toBeNull();
    expect(await store.sessionWorks(session)).toBe(false);
    await store.enable(username);
    expect(await store.signIn("parent-a", "Pass-1-Aa")).not.toBeNull();

    await store.signOutEverywhere(username);
    expect(await store.sessionWorks(session)).toBe(false);
  });

  it("refuses preferred_username before a permanent password is set", async () => {
    const store = memoryAccountStore();
    const user = await store.createUser({});
    await expect(store.setAttributes(user.username, { preferred_username: "x" })).rejects.toThrow();
    await store.setPermanentPassword(user.username, "Pass-1-Aa");
    await expect(store.setAttributes(user.username, { preferred_username: "x" })).resolves.toBeUndefined();
  });

  it("refuses a duplicate email on create and on update, and a duplicate username", async () => {
    const store = memoryAccountStore();
    const first = await store.createUser({ email: "a@example.com" });
    await expect(store.createUser({ email: "a@example.com" })).rejects.toMatchObject({ code: "email-taken" });
    const second = await store.createUser({});
    await expect(store.setAttributes(second.username, { email: "a@example.com" })).rejects.toMatchObject({
      code: "email-taken",
    });
    await store.setPermanentPassword(first.username, "Pass-1-Aa");
    await store.setPermanentPassword(second.username, "Pass-1-Aa");
    await store.setAttributes(first.username, { preferred_username: "x" });
    await expect(store.setAttributes(second.username, { preferred_username: "x" })).rejects.toMatchObject({
      code: "username-taken",
    });
  });
});

describe("memoryLinkStore createLink", () => {
  it("refuses a second link for a member as has-account", async () => {
    const links = memoryLinkStore();
    await links.createLink("sub-1", "member-1");
    await expect(links.createLink("sub-2", "member-1")).rejects.toMatchObject({ code: "has-account" });
    expect(await links.findLink("sub-2")).toBeNull();
  });

  it("throws on a sub that is already linked, like the unique constraint", async () => {
    const links = memoryLinkStore();
    await links.createLink("sub-1", "member-1");
    await expect(links.createLink("sub-1", "member-2")).rejects.toThrow();
  });
});

describe("cognitoAccountStore maps duplicate errors", () => {
  const failWith = (name: string) => {
    vi.spyOn(CognitoIdentityProviderClient.prototype, "send").mockRejectedValue(Object.assign(new Error(name), { name }));
    return cognitoAccountStore({ userPoolId: "pool", region: "us-east-2" });
  };
  afterEach(() => vi.restoreAllMocks());

  it("createUser: a taken email is email-taken", async () => {
    await expect(failWith("UsernameExistsException").createUser({ email: "a@example.com" })).rejects.toMatchObject({
      code: "email-taken",
    });
  });
  it("setAttributes: an alias clash is email-taken for an email and username-taken for a username", async () => {
    const store = failWith("AliasExistsException");
    await expect(store.setAttributes("u", { email: "a@example.com", email_verified: "true" })).rejects.toMatchObject({
      code: "email-taken",
    });
    await expect(store.setAttributes("u", { preferred_username: "x" })).rejects.toMatchObject({ code: "username-taken" });
  });
});
