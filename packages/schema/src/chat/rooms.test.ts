import { describe, expect, it } from "vitest";
import { eventIdAt } from "../events/ids.js";
import type { PrincipalKind } from "../identity/principal.js";
import type { ChatMessage } from "./messages.js";
import { RoomSchema, agentsToAnswer, canReadRoom, seenBy, unreadMessages, type RoomMember } from "./rooms.js";

const household = "0190a000-0000-7000-8000-000000000001";
const other = "0190a000-0000-7000-8000-000000000002";
const room = (visibility: "public" | "private", memberIds: string[] = []) => ({ householdId: household, visibility, memberIds });
const who = (kind: PrincipalKind, extra: { removed?: boolean; householdId?: string } = {}) => ({
  id: "p1",
  kind,
  householdId: household,
  removed: false,
  ...extra,
});

describe("canReadRoom", () => {
  it.each([
    ["public, person in household, no row", room("public"), who("member"), true],
    ["public, agent, no row", room("public"), who("agent"), false],
    ["public, agent, row", room("public", ["p1"]), who("agent"), true],
    ["private, person, no row", room("private"), who("member"), false],
    ["private, person, row", room("private", ["p1"]), who("member"), true],
    ["private, removed person, row", room("private", ["p1"]), who("member", { removed: true }), false],
    ["public, removed person", room("public"), who("member", { removed: true }), false],
    ["public, person of another household", room("public"), who("member", { householdId: other }), false],
    ["private, agent, row", room("private", ["p1"]), who("agent"), true],
    ["private, row but another household", room("private", ["p1"]), who("member", { householdId: other }), false],
  ])("%s -> %s", (_name, r, principal, expected) => {
    expect(canReadRoom(r, principal)).toBe(expected);
  });

  it("an automation reads a public room only with a row", () => {
    expect(canReadRoom(room("public"), who("automation"))).toBe(false);
    expect(canReadRoom(room("public", ["p1"]), who("automation"))).toBe(true);
    expect(canReadRoom(room("private"), who("automation"))).toBe(false);
  });
});

const member = (principalId: string, kind: PrincipalKind, extra: Partial<RoomMember> = {}): RoomMember => ({
  principalId,
  kind,
  displayName: principalId,
  handle: kind === "agent" ? principalId : null,
  removed: false,
  joinedAt: "2026-12-12T10:00:00.000Z",
  lastReadAt: null,
  ...extra,
});

describe("agentsToAnswer", () => {
  const parent = member("parent-a", "member");
  const maple = member("maple", "agent");
  const kid = member("kid-1", "member");

  it("answers a mention of an agent in the room", () => {
    expect(agentsToAnswer({ authorId: "parent-a", body: "hi @maple" }, [parent, kid, maple])).toEqual(["maple"]);
  });

  it("matches a handle whatever its case and returns the agent's id", () => {
    const agent = member("0190a000-0000-7000-8000-0000000000aa", "agent", { handle: "maple" });
    expect(agentsToAnswer({ authorId: "parent-a", body: "@Maple" }, [parent, kid, agent])).toEqual([agent.principalId]);
  });

  it("ignores a mention of an agent that isn't in the room", () => {
    expect(agentsToAnswer({ authorId: "parent-a", body: "hi @other" }, [parent, kid, maple])).toEqual([]);
  });

  it("ignores a mention in code", () => {
    expect(agentsToAnswer({ authorId: "parent-a", body: "`@maple`" }, [parent, kid, maple])).toEqual([]);
  });

  it("always answers when the room is one person and one agent", () => {
    expect(agentsToAnswer({ authorId: "parent-a", body: "no mention" }, [parent, maple])).toEqual(["maple"]);
  });

  it("does not count removed members when deciding that", () => {
    expect(agentsToAnswer({ authorId: "parent-a", body: "hello" }, [parent, maple, member("kid-1", "member", { removed: true })])).toEqual(["maple"]);
    expect(agentsToAnswer({ authorId: "parent-a", body: "hello" }, [parent, kid, maple])).toEqual([]);
  });

  it("never answers an agent's message, even in a room of two", () => {
    expect(agentsToAnswer({ authorId: "maple", body: "@maple" }, [parent, maple])).toEqual([]);
  });

  it("never answers a message from someone who isn't a current person in the room", () => {
    expect(agentsToAnswer({ authorId: "stranger", body: "@maple" }, [parent, maple])).toEqual([]);
    const gone = member("parent-a", "member", { removed: true });
    expect(agentsToAnswer({ authorId: "parent-a", body: "@maple" }, [gone, kid, maple])).toEqual([]);
  });

  it("never answers through a removed agent", () => {
    const gone = member("maple", "agent", { removed: true });
    expect(agentsToAnswer({ authorId: "parent-a", body: "@maple" }, [parent, kid, gone])).toEqual([]);
    expect(agentsToAnswer({ authorId: "parent-a", body: "hi" }, [parent, gone])).toEqual([]);
  });

  it("an automation never answers and is never asked", () => {
    const weather = member("weather", "automation");
    expect(agentsToAnswer({ authorId: "parent-a", body: "@weather" }, [parent, weather])).toEqual([]);
    // Nor does it call an agent, even by mention.
    expect(agentsToAnswer({ authorId: "weather", body: "@maple" }, [parent, maple, weather])).toEqual([]);
    // One person and one agent are still alone together.
    expect(agentsToAnswer({ authorId: "parent-a", body: "no mention" }, [parent, maple, weather])).toEqual(["maple"]);
  });
});

const message = (authorId: string, at: string): ChatMessage => ({
  id: eventIdAt(new Date(at)),
  roomId: "r",
  authorId,
  parentId: null,
  clientId: "c",
  body: "hi",
  sentAt: at,
  card: null,
  reactions: [],
});

describe("unreadMessages", () => {
  const me = member("me", "member", { joinedAt: "2026-12-12T10:00:00.000Z", lastReadAt: "2026-12-12T12:00:00.000Z" });

  it("counts newer messages and replies, not my own", () => {
    const old = message("x", "2026-12-12T11:00:00.000Z");
    const newer = message("x", "2026-12-12T12:00:00.001Z");
    const reply = { ...message("y", "2026-12-12T13:00:00.000Z"), parentId: newer.id };
    const mine = message("me", "2026-12-12T13:30:00.000Z");
    expect(unreadMessages([old, newer, reply, mine], me)).toEqual([newer, reply]);
  });

  it("does not count a message at exactly the marker", () => {
    expect(unreadMessages([message("x", "2026-12-12T12:00:00.000Z")], me)).toEqual([]);
  });

  it("counts from when I joined when there is no marker", () => {
    const joined = { ...me, lastReadAt: null };
    const before = message("x", "2026-12-12T09:00:00.000Z");
    const after = message("x", "2026-12-12T10:30:00.000Z");
    expect(unreadMessages([before, after], joined)).toEqual([after]);
  });

  it("is empty in a room I haven't joined", () => {
    expect(unreadMessages([message("x", "2026-12-12T13:00:00.000Z")], undefined)).toEqual([]);
  });
});

describe("seenBy", () => {
  const sent = message("author", "2026-12-12T12:00:00.000Z");
  const author = member("author", "member", { lastReadAt: "2026-12-12T13:00:00.000Z" });

  it("is seen by a person whose marker equals the message's time", () => {
    const reader = member("reader", "member", { lastReadAt: "2026-12-12T12:00:00.000Z" });
    const early = member("early", "member", { lastReadAt: "2026-12-12T11:59:59.999Z" });
    const never = member("never", "member");
    expect(seenBy(sent, [author, reader, early, never])).toEqual([reader]);
  });

  it("leaves out the author and agents", () => {
    const agent = member("maple", "agent", { lastReadAt: "2026-12-12T13:00:00.000Z" });
    const reader = member("reader", "member", { lastReadAt: "2026-12-12T13:00:00.000Z" });
    expect(seenBy(sent, [author, agent, reader])).toEqual([reader]);
  });

  it("an automation's read marker never counts as seen", () => {
    const weather = member("weather", "automation", { lastReadAt: "2026-12-12T13:00:00.000Z" });
    expect(seenBy(sent, [author, weather])).toEqual([]);
  });
});

describe("RoomSchema", () => {
  const person = member("0190a000-0000-7000-8000-0000000000a1", "member");
  const value = {
    id: "0190a000-0000-7000-8000-000000000009",
    name: "Family",
    visibility: "public",
    createdAt: "2026-12-12T10:00:00.000Z",
    members: [person],
  };

  it("parses a room with its members", () => {
    expect(RoomSchema.parse(value)).toEqual(value);
  });

  it("parses a room an automation is in", () => {
    const joined = { ...value, members: [person, { ...person, kind: "automation", displayName: "Morning weather" }] };
    expect(RoomSchema.parse(joined)).toEqual(joined);
  });

  it.each([
    ["an unknown visibility", { ...value, visibility: "secret" }],
    ["an empty name", { ...value, name: "" }],
    ["an unknown kind of member", { ...value, members: [{ ...person, kind: "guest" }] }],
    ["a handle no agent can have", { ...value, members: [{ ...person, kind: "agent", handle: "Not a handle" }] }],
  ])("refuses %s", (_name, room) => {
    expect(RoomSchema.safeParse(room).success).toBe(false);
  });
});
