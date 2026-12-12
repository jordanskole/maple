import { PLACEHOLDER_HOUSEHOLD, PLACEHOLDER_MEMBERS } from "@maple/schema";
import { beforeEach, describe, expect, it } from "vitest";
import { DEV_SESSION_STORAGE_KEY, DevIdentityProvider } from "./dev-provider.js";
import { SessionChangedError, type KeyValueStorage } from "./provider.js";

function memoryStorage(): KeyValueStorage & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => void map.set(key, value),
    removeItem: (key) => void map.delete(key),
  };
}

const kid1 = PLACEHOLDER_MEMBERS.find((member) => member.displayName === "Kid 1")!;

describe("DevIdentityProvider", () => {
  let storage: ReturnType<typeof memoryStorage>;
  let provider: DevIdentityProvider;

  beforeEach(() => {
    storage = memoryStorage();
    provider = new DevIdentityProvider({ storage });
  });

  it("has no identity before anyone signs in", async () => {
    expect(await provider.getIdentity()).toBeNull();
  });

  it("lists the five placeholder members in fixture order", async () => {
    const choices = await provider.listSignInChoices();
    expect(choices.map((choice) => choice.displayName)).toEqual(["Parent A", "Parent B", "Kid 1", "Kid 2", "Kid 3"]);
    expect(choices[2]).toEqual({ memberId: kid1.id, displayName: "Kid 1", detail: "kid" });
  });

  it("signs in as a member", async () => {
    const identity = await provider.signIn({ memberId: kid1.id });
    expect(identity).toEqual({
      memberId: kid1.id,
      householdId: PLACEHOLDER_HOUSEHOLD.id,
      displayName: "Kid 1",
    });
    expect(storage.map.get(DEV_SESSION_STORAGE_KEY)).toBe(kid1.id);
  });

  it("restores the identity from storage in a new provider", async () => {
    await provider.signIn({ memberId: kid1.id });
    const again = new DevIdentityProvider({ storage });
    expect((await again.getIdentity())?.memberId).toBe(kid1.id);
  });

  it("authHeaders carries x-maple-dev-member for the picked member", async () => {
    await provider.signIn({ memberId: kid1.id });
    expect(await provider.authHeaders(kid1.id)).toEqual({ "x-maple-dev-member": kid1.id });
  });

  it("authHeaders refuses once another tab picks someone else or signs out", async () => {
    await provider.signIn({ memberId: kid1.id });
    const otherTab = new DevIdentityProvider({ storage });
    await otherTab.signIn({ memberId: PLACEHOLDER_MEMBERS[0]!.id });
    await expect(provider.authHeaders(kid1.id)).rejects.toBeInstanceOf(SessionChangedError);
    await otherTab.signOut();
    await expect(provider.authHeaders(kid1.id)).rejects.toBeInstanceOf(SessionChangedError);
  });

  it("signing out one member leaves someone else's sign-in alone", async () => {
    await provider.signIn({ memberId: kid1.id });
    await provider.signOut({ memberId: PLACEHOLDER_MEMBERS[0]!.id });
    expect((await provider.getIdentity())?.memberId).toBe(kid1.id);
    await provider.signOut({ memberId: kid1.id });
    expect(await provider.getIdentity()).toBeNull();
  });

  it("signs out", async () => {
    await provider.signIn({ memberId: kid1.id });
    await provider.signOut();
    expect(await provider.getIdentity()).toBeNull();
  });

  it("rejects an unknown member", async () => {
    await expect(provider.signIn({ memberId: "nope" })).rejects.toThrow("Unknown member");
  });

  it("rejects a sign-in without a member", async () => {
    await expect(provider.signIn()).rejects.toThrow();
  });

  it("treats a stale stored member id as signed out and clears it", async () => {
    storage.setItem(DEV_SESSION_STORAGE_KEY, "not-a-member");
    expect(await provider.getIdentity()).toBeNull();
    expect(storage.map.has(DEV_SESSION_STORAGE_KEY)).toBe(false);
  });
});
