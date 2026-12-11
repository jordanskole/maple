import { PLACEHOLDER_HOUSEHOLD } from "@maple/schema";
import { describe, expect, it } from "vitest";
import { COGNITO_PROVIDER } from "../src/aws/claims.js";
import { addMember, setUsername, type AccountDeps, type CognitoUser } from "./accounts.js";

function fakes() {
  const users: (CognitoUser & { attributes: Record<string, string>; password?: string })[] = [];
  const households = new Map<string, string>([[PLACEHOLDER_HOUSEHOLD.id, PLACEHOLDER_HOUSEHOLD.name]]);
  const roleNames = new Map<string, string[]>([[PLACEHOLDER_HOUSEHOLD.id, ["parent", "kid"]]]);
  const members: { id: string; householdId: string; displayName: string; roleName: string }[] = [];
  const links: { provider: string; providerUserId: string; memberId: string }[] = [];
  let next = 0;
  const id = () => `00000000-0000-7000-8000-${String(++next).padStart(12, "0")}`;
  const deps: AccountDeps = {
    findByPreferredUsername: async (u) => users.find((x) => x.attributes.preferred_username === u.toLowerCase()) ?? null,
    findByEmail: async (e) => users.find((x) => x.attributes.email === e.toLowerCase()) ?? null,
    createUser: async ({ email }) => {
      const attributes: Record<string, string> = email ? { email, email_verified: "true" } : {};
      const user = { username: id(), sub: id(), attributes };
      users.push(user);
      return user;
    },
    setPermanentPassword: async (username, password) => {
      users.find((x) => x.username === username)!.password = password;
    },
    setAttributes: async (username, attributes) => {
      Object.assign(users.find((x) => x.username === username)!.attributes, attributes);
    },
    roleExists: async (householdId, name) => (roleNames.get(householdId) ?? []).includes(name),
    findOrCreateHousehold: async ({ householdId, newHousehold }) => {
      if (householdId) {
        if (!households.has(householdId)) throw new Error("no such household");
        return householdId;
      }
      const created = id();
      households.set(created, newHousehold!);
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
    findLink: async (sub) => links.find((l) => l.providerUserId === sub) ?? null,
    findLinkByMember: async (memberId) => links.find((l) => l.memberId === memberId) ?? null,
    createLink: async (sub, memberId) => void links.push({ provider: COGNITO_PROVIDER, providerUserId: sub, memberId }),
    generatePassword: () => "Generated-Pass-1",
  };
  return { deps, users, members, links, households };
}

const parentInput = { householdId: PLACEHOLDER_HOUSEHOLD.id, name: "Parent A", roleName: "parent", username: "parent-a" };

describe("addMember", () => {
  it("creates the member, the Cognito account and the link to its sub", async () => {
    const { deps, users, members, links } = fakes();
    const result = await addMember(deps, { ...parentInput, email: "a@example.com" });
    expect(users).toHaveLength(1);
    expect(members).toHaveLength(1);
    expect(links).toEqual([{ provider: "cognito", providerUserId: users[0]!.sub, memberId: result.memberId }]);
    expect(result).toMatchObject({ password: "Generated-Pass-1", repaired: false });
    expect(users[0]!.password).toBe("Generated-Pass-1");
    expect(users[0]!.attributes).toMatchObject({ preferred_username: "parent-a", email: "a@example.com", email_verified: "true" });
  });

  it("repairs a missing link for an existing username without creating anything else, then does nothing", async () => {
    const { deps, users, members, links } = fakes();
    await addMember(deps, parentInput);
    links.length = 0;

    const repaired = await addMember(deps, parentInput);
    expect(repaired).toEqual({ memberId: members[0]!.id, repaired: true });
    expect(users).toHaveLength(1);
    expect(members).toHaveLength(1);
    expect(links).toHaveLength(1);

    const again = await addMember(deps, parentInput);
    expect(again).toEqual({ memberId: members[0]!.id, repaired: false });
    expect(links).toHaveLength(1);
  });

  it("refuses an email another account already uses, writing nothing", async () => {
    const { deps, users, members, links } = fakes();
    await addMember(deps, { ...parentInput, email: "a@example.com" });
    await expect(
      addMember(deps, { ...parentInput, name: "Parent B", username: "parent-b", email: "a@example.com" }),
    ).rejects.toThrow(/email already used/);
    expect(users).toHaveLength(1);
    expect(members).toHaveLength(1);
    expect(links).toHaveLength(1);
  });

  it("a role name that is not a starter role with --new-household creates nothing", async () => {
    const { deps, households, users, members } = fakes();
    const input = { name: "Parent A", roleName: "parnet", username: "parent-a", newHousehold: "Home" };
    await expect(addMember(deps, input)).rejects.toThrow(/parnet/);
    expect(households.size).toBe(1);
    expect(users).toHaveLength(0);
    expect(members).toHaveLength(0);
  });

  it("an unknown role in an existing household creates no member or account", async () => {
    const { deps, users, members } = fakes();
    await expect(addMember(deps, { ...parentInput, roleName: "nope" })).rejects.toThrow(
      "There is no role named nope in this household",
    );
    expect(users).toHaveLength(0);
    expect(members).toHaveLength(0);
  });

  it("re-run with --new-household creates no second household or member", async () => {
    const { deps, members, links, households } = fakes();
    const input = { name: "Parent A", roleName: "parent", username: "parent-a", newHousehold: "Home" };
    const first = await addMember(deps, input);
    const again = await addMember(deps, input);
    expect(again).toEqual({ memberId: first.memberId, repaired: false });
    expect(households.size).toBe(2);
    expect(members).toHaveLength(1);
    expect(links).toHaveLength(1);
  });

  it("re-run for a linked username with a different name creates no member and returns the linked one", async () => {
    const { deps, members } = fakes();
    const first = await addMember(deps, parentInput);
    const again = await addMember(deps, { ...parentInput, name: "Parent Typo" });
    expect(again).toEqual({ memberId: first.memberId, repaired: false });
    expect(members).toHaveLength(1);
  });

  it("refuses a second account for a member who already has one", async () => {
    const { deps, users, links } = fakes();
    await addMember(deps, parentInput);
    await expect(addMember(deps, { ...parentInput, username: "parent-a-typo" })).rejects.toThrow(/already has an account/);
    expect(users).toHaveLength(1);
    expect(links).toHaveLength(1);
  });
});

describe("setUsername", () => {
  it("changes the preferred_username people sign in with", async () => {
    const { deps, users } = fakes();
    await addMember(deps, parentInput);
    await setUsername(deps, { from: "parent-a", to: "mom" });
    expect(users[0]!.attributes.preferred_username).toBe("mom");
  });

  it("refuses an unknown username", async () => {
    const { deps } = fakes();
    await expect(setUsername(deps, { from: "nobody", to: "x" })).rejects.toThrow(/no account/);
  });

  it("refuses a username someone else has", async () => {
    const { deps } = fakes();
    await addMember(deps, parentInput);
    await addMember(deps, { ...parentInput, name: "Parent B", username: "parent-b" });
    await expect(setUsername(deps, { from: "parent-a", to: "parent-b" })).rejects.toThrow(/already taken/);
  });
});
