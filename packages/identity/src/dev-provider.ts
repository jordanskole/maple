import { PLACEHOLDER_MEMBERS, permissionsForRole, type Member, type Session } from "@maple/schema";
import type { IdentityProvider, KeyValueStorage, SignInChoice } from "./provider.js";

export const DEV_SESSION_STORAGE_KEY = "maple.dev.memberId";

/**
 * Local-development stand-in: pick a placeholder member, no passwords, no
 * tokens, no network. The chosen member id is kept in storage.
 */
export class DevIdentityProvider implements IdentityProvider {
  private readonly storage: KeyValueStorage;
  private readonly members: readonly Member[];

  constructor(options: { storage: KeyValueStorage; members?: readonly Member[] }) {
    this.storage = options.storage;
    this.members = options.members ?? PLACEHOLDER_MEMBERS;
  }

  async getSession(): Promise<Session | null> {
    const memberId = this.storage.getItem(DEV_SESSION_STORAGE_KEY);
    if (memberId === null) return null;
    const member = this.findMember(memberId);
    if (!member) {
      this.storage.removeItem(DEV_SESSION_STORAGE_KEY);
      return null;
    }
    return toSession(member);
  }

  async signIn(options?: { memberId?: string }): Promise<Session> {
    const memberId = options?.memberId;
    if (!memberId) throw new Error("Choose a member to sign in as");
    const member = this.findMember(memberId);
    if (!member) throw new Error("Unknown member");
    this.storage.setItem(DEV_SESSION_STORAGE_KEY, member.id);
    return toSession(member);
  }

  async signOut(): Promise<void> {
    this.storage.removeItem(DEV_SESSION_STORAGE_KEY);
  }

  async listSignInChoices(): Promise<SignInChoice[]> {
    return this.members.map((member) => ({
      memberId: member.id,
      displayName: member.displayName,
      role: member.role,
    }));
  }

  private findMember(memberId: string): Member | undefined {
    return this.members.find((member) => member.id === memberId);
  }
}

function toSession(member: Member): Session {
  return {
    memberId: member.id,
    householdId: member.householdId,
    role: member.role,
    permissions: permissionsForRole(member.role),
  };
}
