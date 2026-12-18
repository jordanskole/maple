import { describe, expect, it } from "vitest";
import type { PrincipalKind } from "../identity/principal.js";
import { type OwnerLookup, validateOwnership } from "./ownership.js";

const table: Record<string, { kind: PrincipalKind; ownerIds: string[] }> = {
  m1: { kind: "member", ownerIds: [] },
  m2: { kind: "member", ownerIds: [] },
  a1: { kind: "agent", ownerIds: ["m1"] },
  a2: { kind: "agent", ownerIds: ["a1"] },
  automation: { kind: "automation", ownerIds: [] },
  viaAutomation: { kind: "agent", ownerIds: ["automation"] },
  orphan: { kind: "agent", ownerIds: [] },
  loopA: { kind: "agent", ownerIds: ["loopB"] },
  loopB: { kind: "agent", ownerIds: ["loopC"] },
  loopC: { kind: "agent", ownerIds: ["loopA"] },
  b: { kind: "agent", ownerIds: ["m1"] },
  a: { kind: "agent", ownerIds: ["b"] },
};
const ownersOf: OwnerLookup = (id) => table[id];

describe("validateOwnership", () => {
  it("accepts one member owner", () => {
    expect(validateOwnership("new", ["m1"], ownersOf)).toEqual({ ok: true });
  });
  it("accepts two member owners", () => {
    expect(validateOwnership("new", ["m1", "m2"], ownersOf)).toEqual({ ok: true });
  });
  it("accepts an agent owned by an agent owned by a member", () => {
    expect(validateOwnership("new", ["a2"], ownersOf)).toEqual({ ok: true });
  });
  it("rejects no owners", () => {
    expect(validateOwnership("new", [], ownersOf)).toEqual({ ok: false, reason: "no-owners" });
  });
  it("rejects an unknown owner", () => {
    expect(validateOwnership("new", ["ghost"], ownersOf)).toEqual({
      ok: false,
      reason: "unknown-owner",
    });
  });
  it("rejects a cycle", () => {
    expect(validateOwnership("b", ["a"], ownersOf)).toEqual({ ok: false, reason: "cycle" });
  });
  it("rejects a three-agent loop", () => {
    expect(validateOwnership("loopA", ["loopB"], ownersOf)).toEqual({ ok: false, reason: "cycle" });
  });
  it("rejects an agent owner with no owners", () => {
    expect(validateOwnership("new", ["orphan"], ownersOf)).toEqual({
      ok: false,
      reason: "no-person",
    });
  });
  it("rejects an automation as an owner, directly or up the chain", () => {
    expect(validateOwnership("new", ["automation"], ownersOf)).toEqual({ ok: false, reason: "no-person" });
    expect(validateOwnership("new", ["m1", "automation"], ownersOf)).toEqual({ ok: false, reason: "no-person" });
    expect(validateOwnership("new", ["viaAutomation"], ownersOf)).toEqual({ ok: false, reason: "no-person" });
  });
  it("walks every branch, not just the first", () => {
    expect(validateOwnership("new", ["m1", "orphan"], ownersOf)).toEqual({
      ok: false,
      reason: "no-person",
    });
    expect(validateOwnership("new", ["orphan", "m1"], ownersOf)).toEqual({
      ok: false,
      reason: "no-person",
    });
  });
});
