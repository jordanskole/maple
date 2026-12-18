import { describe, expect, it } from "vitest";
import type { CloudEvent } from "../events/cloud-event.js";
import { createMessagePosted, createReaction, MessagePostedDataSchema, type ChatEventRef, type MessagePostedData } from "./events.js";
import { foldChatEvents } from "./messages.js";

const householdId = "0190a000-0000-7000-8000-000000000001";
const roomId = "0190a000-0000-7000-8000-000000000002";
const parentA = "0190a000-0000-7000-8000-0000000000a1";
const parentB = "0190a000-0000-7000-8000-0000000000b1";
const clientId = (n: number) => `0190a000-0000-7000-8000-0000000001${String(n).padStart(2, "0")}`;

const T0 = Date.parse("2026-12-12T14:00:00.000Z");
const ref = (principalId: string, seconds: number): ChatEventRef => ({
  householdId,
  roomId,
  principalId,
  at: new Date(T0 + seconds * 1000),
});
const post = (principalId: string, seconds: number, n: number, extra: Partial<MessagePostedData> = {}) =>
  createMessagePosted(ref(principalId, seconds), { body: `m${n}`, parentId: null, clientId: clientId(n), ...extra });
const react = (principalId: string, seconds: number, message: CloudEvent, on: boolean, emoji = "👍") =>
  createReaction(ref(principalId, seconds), message.id, on, emoji);

describe("foldChatEvents", () => {
  it("folds an old message that has no card with card null", () => {
    const old = post(parentA, 0, 1);
    expect(MessagePostedDataSchema.parse(old.data)).not.toHaveProperty("card");
    expect(foldChatEvents([old])[0]!.card).toBeNull();
  });

  it("carries a card", () => {
    const card = { v: 1 as const, blocks: [{ type: "heading" as const, text: "Today" }, { type: "divider" as const }] };
    expect(foldChatEvents([post(parentA, 0, 1, { card })])[0]!.card).toEqual(card);
  });

  it("keeps a message whose card this release can't read, with its body and card null", () => {
    for (const card of [{ v: 1, blocks: [] }, { v: 2, blocks: [{ type: "divider" }] }, { v: 1, blocks: [{ type: "image", src: "x" }] }]) {
      const later = { ...post(parentA, 0, 1), data: { body: "m1", parentId: null, clientId: clientId(1), card } };
      expect(foldChatEvents([later])).toEqual([expect.objectContaining({ id: later.id, body: "m1", card: null })]);
    }
  });

  it("still skips a message whose body is not valid", () => {
    const bad = { ...post(parentA, 0, 1), data: { body: "", parentId: null, clientId: clientId(1), card: { v: 1, blocks: [{ type: "divider" }] } } };
    expect(foldChatEvents([bad])).toEqual([]);
  });

  it("refuses to create a message with an invalid card", () => {
    expect(() => post(parentA, 0, 1, { card: { v: 1, blocks: [] } })).toThrow();
  });

  it("returns messages oldest first, with what the screen needs", () => {
    const first = post(parentA, 0, 1);
    const second = post(parentB, 5, 2, { agentVersionId: clientId(9), cutOff: true });
    expect(foldChatEvents([second, first])).toEqual([
      { id: first.id, roomId, authorId: parentA, parentId: null, clientId: clientId(1), body: "m1", sentAt: first.time, card: null, reactions: [] },
      {
        id: second.id,
        roomId,
        authorId: parentB,
        parentId: null,
        clientId: clientId(2),
        body: "m2",
        sentAt: second.time,
        agentVersionId: clientId(9),
        cutOff: true,
        card: null,
        reactions: [],
      },
    ]);
  });

  it("ignores a reaction filed in another room than its message", () => {
    const message = post(parentA, 0, 1);
    const stray = { ...react(parentB, 1, message, true), roomid: "0190a000-0000-7000-8000-000000000008" };
    const { roomid: _roomid, ...nowhere } = react(parentB, 2, message, true, "🎉");
    expect(foldChatEvents([message, stray, nowhere])[0]!.reactions).toEqual([]);
  });

  it("shows a message once when its clientId was sent twice, keeping the earlier", () => {
    const first = post(parentA, 0, 1);
    const retry = post(parentA, 3, 1);
    const folded = foldChatEvents([retry, first]);
    expect(folded.map((m) => m.id)).toEqual([first.id]);
  });

  it("keeps two messages with one clientId from different authors", () => {
    const a = post(parentA, 0, 1);
    const b = post(parentB, 1, 1);
    expect(foldChatEvents([a, b]).map((m) => m.id)).toEqual([a.id, b.id]);
  });

  it("adds, removes and re-adds a reaction: the latest event decides", () => {
    const message = post(parentA, 0, 1);
    const added = react(parentB, 1, message, true);
    const removed = react(parentB, 2, message, false);
    const readded = react(parentB, 3, message, true);
    expect(foldChatEvents([message, added]).at(0)?.reactions).toEqual([{ emoji: "👍", principalIds: [parentB] }]);
    expect(foldChatEvents([message, added, removed]).at(0)?.reactions).toEqual([]);
    expect(foldChatEvents([message, added, removed, readded]).at(0)?.reactions).toEqual([{ emoji: "👍", principalIds: [parentB] }]);
  });

  it("ignores a reaction to a message that isn't loaded", () => {
    const elsewhere = post(parentA, 0, 1);
    const other = post(parentA, 1, 2);
    expect(foldChatEvents([other, react(parentB, 2, elsewhere, true)])).toEqual([expect.objectContaining({ id: other.id, reactions: [] })]);
  });

  it("keeps a reply whose parent isn't loaded", () => {
    const reply = post(parentA, 1, 1, { parentId: "0190a000-0000-7000-8000-000000000fff" });
    expect(foldChatEvents([reply]).map((m) => m.parentId)).toEqual(["0190a000-0000-7000-8000-000000000fff"]);
  });

  it("gives the same result whatever order the events come in", () => {
    const m1 = post(parentA, 0, 1);
    const m2 = post(parentB, 2, 2);
    const events = [m1, m2, post(parentA, 4, 1), react(parentB, 5, m1, true), react(parentA, 6, m1, true), react(parentB, 7, m1, false), react(parentB, 8, m2, true, "🎉")];
    const expected = foldChatEvents(events);
    expect(foldChatEvents([...events].reverse())).toEqual(expected);
    expect(foldChatEvents([events[3]!, events[6]!, events[1]!, events[5]!, events[0]!, events[4]!, events[2]!])).toEqual(expected);
  });

  it("drops an emoji nobody holds any more", () => {
    const message = post(parentA, 0, 1);
    const events = [message, react(parentB, 1, message, true, "🎉"), react(parentA, 2, message, true), react(parentB, 3, message, false, "🎉")];
    expect(foldChatEvents(events).at(0)?.reactions).toEqual([{ emoji: "👍", principalIds: [parentA] }]);
  });

  it("moves a reaction and a reply from the discarded copy of a retried message to the kept one", () => {
    const first = post(parentA, 0, 1);
    const retry = post(parentA, 3, 1);
    const reply = post(parentB, 4, 2, { parentId: retry.id });
    const folded = foldChatEvents([first, retry, reply, react(parentB, 5, retry, true), react(parentA, 6, first, true, "🎉")]);
    expect(folded.map((m) => [m.id, m.parentId])).toEqual([[first.id, null], [reply.id, first.id]]);
    expect(folded[0]!.reactions).toEqual([{ emoji: "👍", principalIds: [parentB] }, { emoji: "🎉", principalIds: [parentA] }]);
  });

  it("keeps a reaction whose id sorts before its message's (clock skew)", () => {
    const message = post(parentA, 10, 1);
    const early = react(parentB, 5, message, true);
    expect(foldChatEvents([message, early]).at(0)?.reactions).toEqual([{ emoji: "👍", principalIds: [parentB] }]);
  });

  it("skips what it can't parse", () => {
    const good = post(parentA, 0, 1);
    const { roomid: _roomid, ...noRoom } = post(parentA, 1, 2);
    const badData = { ...post(parentA, 2, 3), data: { body: "" } };
    const unknown = { ...post(parentA, 3, 4), type: "Chat.Other.Happened" };
    expect(foldChatEvents([noRoom, badData, unknown, good]).map((m) => m.id)).toEqual([good.id]);
  });
});
