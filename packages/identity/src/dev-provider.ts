import { PLACEHOLDER_MEMBERS } from "@maple/schema";
import {
  SessionChangedError,
  type IdentityProvider,
  type KeyValueStorage,
  type SignedInIdentity,
  type SignInChoice,
} from "./provider.js";

export const DEV_SESSION_STORAGE_KEY = "maple.dev.memberId";

type PlaceholderMember = (typeof PLACEHOLDER_MEMBERS)[number];

/**
 * Local-development stand-in: pick a placeholder member, no passwords, no
 * tokens, no network. The chosen member id is kept in storage, and sent in a
 * header that only the local API accepts.
 */
export class DevIdentityProvider implements IdentityProvider {
  private readonly storage: KeyValueStorage;
  private readonly members: readonly PlaceholderMember[];

  constructor(options: { storage: KeyValueStorage; members?: readonly PlaceholderMember[] }) {
    this.storage = options.storage;
    this.members = options.members ?? PLACEHOLDER_MEMBERS;
  }

  async getIdentity(): Promise<SignedInIdentity | null> {
    const memberId = this.storage.getItem(DEV_SESSION_STORAGE_KEY);
    if (memberId === null) return null;
    const member = this.findMember(memberId);
    if (!member) {
      this.storage.removeItem(DEV_SESSION_STORAGE_KEY);
      return null;
    }
    return toIdentity(member);
  }

  async signIn(options?: { memberId?: string }): Promise<SignedInIdentity> {
    const memberId = options?.memberId;
    if (!memberId) throw new Error("Choose a member to sign in as");
    const member = this.findMember(memberId);
    if (!member) throw new Error("Unknown member");
    this.storage.setItem(DEV_SESSION_STORAGE_KEY, member.id);
    return toIdentity(member);
  }

  async signOut(options?: { memberId?: string }): Promise<void> {
    if (options?.memberId && options.memberId !== this.storage.getItem(DEV_SESSION_STORAGE_KEY)) return;
    this.storage.removeItem(DEV_SESSION_STORAGE_KEY);
  }

  async listSignInChoices(): Promise<SignInChoice[]> {
    return this.members.map((member) => ({
      memberId: member.id,
      displayName: member.displayName,
      detail: member.starterRole,
    }));
  }

  async authHeaders(memberId: string): Promise<Record<string, string>> {
    if (this.storage.getItem(DEV_SESSION_STORAGE_KEY) !== memberId) throw new SessionChangedError();
    return { "x-maple-dev-member": memberId };
  }

  private findMember(memberId: string): PlaceholderMember | undefined {
    return this.members.find((member) => member.id === memberId);
  }
}

function toIdentity(member: PlaceholderMember): SignedInIdentity {
  return { memberId: member.id, householdId: member.householdId, displayName: member.displayName };
}
