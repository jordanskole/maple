import { createHash, randomUUID } from "node:crypto";
import { emailTaken as emailTakenError, hasAccount, usernameTaken as usernameTakenError, type AccountStore, type CognitoUser, type LinkStore } from "./accounts.js";

type Entry = CognitoUser & {
  attributes: Record<string, string>;
  enabled: boolean;
  /** Null until a permanent password is set, which is what confirms an account. Never the password itself. */
  passwordHash: string | null;
  sessions: Set<string>;
};

/** What Cognito's sign-in page and token refresh would answer, so tests can check who gets in. */
export type MemoryAccountStore = AccountStore & {
  /** Sign in with a username or email. Returns a new session, or null when refused: a wrong password or a disabled account. */
  signIn(login: string, password: string): Promise<string | null>;
  /** Whether a session can still renew: not signed out, and the account is enabled. */
  sessionWorks(session: string): Promise<boolean>;
};

const hash = (password: string) => createHash("sha256").update(password).digest("hex");

/**
 * An in-memory user pool for tests and local development: nothing reaches AWS, and it forgets on restart. It knows
 * nothing of links, so `signIn` can succeed for an unlinked account, which the pre token generation trigger refuses.
 */
export function memoryAccountStore(): MemoryAccountStore {
  const entries: Entry[] = [];
  const view = (e: Entry | undefined): CognitoUser | null =>
    e ? { username: e.username, sub: e.sub, preferredUsername: e.attributes.preferred_username ?? null } : null;
  const byUsername = (username: string) => {
    const entry = entries.find((e) => e.username === username);
    if (!entry) throw new Error("No such user");
    return entry;
  };

  const emailTaken = (email: string | undefined, except?: Entry) =>
    email !== undefined && entries.some((e) => e !== except && e.attributes.email === email.toLowerCase());

  return {
    findByPreferredUsername: async (u) => view(entries.find((e) => e.attributes.preferred_username === u.toLowerCase())),
    findByEmail: async (email) => view(entries.find((e) => e.attributes.email === email.toLowerCase())),
    findBySub: async (sub) => view(entries.find((e) => e.sub === sub)),
    list: async () => entries.map((e) => view(e)!),
    createUser: async ({ email }) => {
      if (emailTaken(email)) throw emailTakenError();
      const entry: Entry = {
        username: randomUUID(),
        sub: randomUUID(),
        preferredUsername: null,
        attributes: email ? { email: email.toLowerCase(), email_verified: "true" } : {},
        enabled: true,
        passwordHash: null,
        sessions: new Set(),
      };
      entries.push(entry);
      return view(entry)!;
    },
    setPermanentPassword: async (username, password) => {
      byUsername(username).passwordHash = hash(password);
    },
    setAttributes: async (username, attributes) => {
      const entry = byUsername(username);
      const next = attributes.preferred_username;
      // Like Cognito: only a confirmed account can have a preferred username, and aliases are unique.
      if (next && entry.passwordHash === null) throw new Error("preferred_username needs a confirmed account");
      if (emailTaken(attributes.email, entry)) throw emailTakenError();
      if (next && entries.some((e) => e !== entry && e.attributes.preferred_username === next)) {
        throw usernameTakenError();
      }
      Object.assign(entry.attributes, attributes, attributes.email ? { email: attributes.email.toLowerCase() } : {});
    },
    disable: async (username) => void (byUsername(username).enabled = false),
    enable: async (username) => void (byUsername(username).enabled = true),
    signOutEverywhere: async (username) => byUsername(username).sessions.clear(),
    signIn: async (login, password) => {
      const name = login.toLowerCase();
      const entry = entries.find((e) => e.attributes.preferred_username === name || e.attributes.email === name);
      if (!entry?.enabled || entry.passwordHash !== hash(password)) return null;
      const session = randomUUID();
      entry.sessions.add(session);
      return session;
    },
    sessionWorks: async (session) => entries.some((e) => e.enabled && e.sessions.has(session)),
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
    createLink: async (sub, memberId) => {
      if ([...links.values()].includes(memberId)) throw hasAccount();
      if (links.has(sub)) throw new Error("That account is already linked");
      links.set(sub, memberId);
    },
  };
}
