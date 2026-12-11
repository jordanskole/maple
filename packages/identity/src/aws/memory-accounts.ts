import { randomUUID } from "node:crypto";
import { AccountError, type AccountStore, type CognitoUser, type LinkStore } from "./accounts.js";

type Entry = CognitoUser & { attributes: Record<string, string> };

/** An in-memory user pool for tests and local development: nothing reaches AWS, and it forgets on restart. */
export function memoryAccountStore(): AccountStore {
  const entries: Entry[] = [];
  const view = (e: Entry | undefined): CognitoUser | null =>
    e ? { username: e.username, sub: e.sub, preferredUsername: e.attributes.preferred_username ?? null } : null;
  const byUsername = (username: string) => {
    const entry = entries.find((e) => e.username === username);
    if (!entry) throw new Error("No such user");
    return entry;
  };

  return {
    findByPreferredUsername: async (u) => view(entries.find((e) => e.attributes.preferred_username === u.toLowerCase())),
    findByEmail: async (email) => view(entries.find((e) => e.attributes.email === email.toLowerCase())),
    findBySub: async (sub) => view(entries.find((e) => e.sub === sub)),
    list: async () => entries.map((e) => view(e)!),
    createUser: async ({ email }) => {
      const entry: Entry = {
        username: randomUUID(),
        sub: randomUUID(),
        preferredUsername: null,
        attributes: email ? { email, email_verified: "true" } : {},
      };
      entries.push(entry);
      return view(entry)!;
    },
    setPermanentPassword: async (username) => void byUsername(username),
    setAttributes: async (username, attributes) => {
      const entry = byUsername(username);
      const next = attributes.preferred_username;
      // Like Cognito's alias rule.
      if (next && entries.some((e) => e !== entry && e.attributes.preferred_username === next)) {
        throw new AccountError("username-taken", "That username is already taken.");
      }
      Object.assign(entry.attributes, attributes);
    },
    disable: async (username) => void byUsername(username),
    enable: async (username) => void byUsername(username),
    signOutEverywhere: async (username) => void byUsername(username),
  };
}

/** Links in memory, to pair with `memoryAccountStore()` so fake accounts and their links disappear together. */
export function memoryLinkStore(): LinkStore {
  const links = new Map<string, string>(); // sub -> member id
  return {
    findLink: async (sub) => (links.has(sub) ? { memberId: links.get(sub)! } : null),
    findLinkByMember: async (memberId) => {
      for (const [sub, member] of links) if (member === memberId) return { providerUserId: sub };
      return null;
    },
    linksForMembers: async (memberIds) => {
      const result = new Map<string, string>();
      for (const [sub, member] of links) if (memberIds.includes(member)) result.set(member, sub);
      return result;
    },
    createLink: async (sub, memberId) => void links.set(sub, memberId),
  };
}
