import { createEvent, fillParams, MAX_BODY_LENGTH, PLACEHOLDER_HOUSEHOLD, type ActionContext, type PlaceholderScope } from "@maple/schema";
import { describe, expect, it } from "vitest";
import type { z } from "zod";
import { postMessage } from "./post-message.js";

type Params = z.input<typeof postMessage.params>;
type Posted = Parameters<ActionContext["household"]["postMessage"]>;

const ROOM = "01a252f3-3503-7000-8000-000000000001";
const MESSAGE_ID = "01a252f3-3505-7000-8000-000000000001";
const SCOPE: PlaceholderScope = {
  appointments: { items: [{ title: "Dentist", time: "9:00 AM", location: "" }, { title: "*Piano*\nlesson", time: "4:00 PM", location: "Main St" }], none: [] },
  long: { word: "x".repeat(600), many: Array.from({ length: 51 }, () => "x") },
};
const EACH = "{{#each appointments.items}}{{this.time}} {{this.title}}\n{{/each}}";
const list = (items: string): Params["card"] => ({ v: 1, blocks: [{ type: "list", items }] });

function setup() {
  const posted: Posted[] = [];
  const ctx: ActionContext = {
    event: createEvent({
      id: "1",
      source: "/test",
      type: "Test.Thing.Happened",
      time: "2026-12-18T12:00:00.000Z",
      householdid: PLACEHOLDER_HOUSEHOLD.id,
      data: {},
    }),
    idempotencyKey: "run-1:action-0",
    household: {
      householdId: PLACEHOLDER_HOUSEHOLD.id,
      timeZone: async () => null,
      listAppointments: async () => [],
      searchMail: async () => Promise.reject(new Error("It reads no mail")),
      newMail: async () => Promise.reject(new Error("It reads no mail")),
      async postMessage(...args) {
        posted.push(args);
        return { messageId: MESSAGE_ID };
      },
    },
  };
  /** As the runner does: check the saved params, fill them, then check what they filled to. */
  const run = async (params: Params) => {
    const saved = postMessage.params.parse(params);
    return postMessage.run!(postMessage.filledParams!.parse(fillParams(saved, SCOPE, postMessage.params)), ctx);
  };
  return { posted, run };
}

describe("postMessage", () => {
  it("posts the filled text and card, splitting the list template into items", async () => {
    const { posted, run } = setup();
    const result = await run({
      room: ROOM,
      text: "Today: {{#each appointments.items}}{{this.title}}. {{/each}}",
      card: {
        v: 1,
        blocks: [
          { type: "heading", text: "{{#each appointments.items}}{{this.time}} {{/each}}" },
          { type: "text", text: "**On today** {{#each appointments.items}}{{this.title}} {{/each}}" },
          { type: "list", items: EACH },
          { type: "facts", facts: [{ label: "First", value: "{{#each appointments.items}}{{this.title}};{{/each}}" }] },
          { type: "divider" },
        ],
      },
    });
    expect(result).toEqual({ messageId: MESSAGE_ID });
    expect(posted).toEqual([
      [
        ROOM,
        {
          body: "Today: Dentist. \\*Piano\\*\nlesson.",
          card: {
            v: 1,
            blocks: [
              { type: "heading", text: "9:00 AM 4:00 PM " },
              { type: "text", text: "**On today** Dentist \\*Piano\\*\nlesson " },
              { type: "list", items: ["9:00 AM Dentist", "4:00 PM \\*Piano\\* lesson"] },
              { type: "facts", facts: [{ label: "First", value: "Dentist;*Piano*\nlesson;" }] },
              { type: "divider" },
            ],
          },
        },
        "run-1:action-0",
      ],
    ]);
  });

  it("posts without a card", async () => {
    const { posted, run } = setup();
    await run({ room: ROOM, text: "Good morning" });
    expect(posted).toEqual([[ROOM, { body: "Good morning" }, "run-1:action-0"]]);
  });

  it("drops blank lines from a list, and spaces around an item", async () => {
    const { posted, run } = setup();
    await run({ room: ROOM, text: "Hi", card: list("\n  Milk\r\n\n   \nEggs  \n") });
    expect(posted[0]![1].card!.blocks).toEqual([{ type: "list", items: ["Milk", "Eggs"] }]);
  });

  describe("leaves out what fills to nothing", () => {
    const NONE = "{{#each appointments.none}}{{this}}\n{{/each}}";
    const PLACES = "{{#each appointments.items}}{{this.location}}{{/each}}";
    const cardOf = async (...blocks: NonNullable<Params["card"]>["blocks"]) => {
      const { posted, run } = setup();
      await run({ room: ROOM, text: "Good morning", card: { v: 1, blocks } });
      expect(posted).toHaveLength(1);
      expect(posted[0]![1].body).toBe("Good morning");
      return posted[0]![1].card;
    };

    it("a heading or text block, on a day with nothing on", async () => {
      const kept = { type: "text" as const, text: "Have a good day" };
      expect(await cardOf({ type: "heading", text: NONE }, { type: "text", text: ` ${NONE}\n` }, kept)).toEqual({ v: 1, blocks: [kept] });
    });

    it("a fact with no value or no label, and keeps the others", async () => {
      const noPlace = "{{#each appointments.none}}{{this.location}}{{/each}}";
      const facts = [{ label: "Where", value: noPlace }, { label: " ", value: "Main St" }, { label: "Later", value: PLACES }];
      expect(await cardOf({ type: "facts", facts })).toEqual({ v: 1, blocks: [{ type: "facts", facts: [{ label: "Later", value: "Main St" }] }] });
    });

    it("a facts block with no facts left", async () => {
      expect(await cardOf({ type: "facts", facts: [{ label: "Where", value: NONE }] }, { type: "heading", text: "Today" })).toEqual({ v: 1, blocks: [{ type: "heading", text: "Today" }] });
    });

    it("the whole card when no block is left, posting the message alone", async () => {
      expect(await cardOf({ type: "heading", text: NONE }, { type: "text", text: NONE }, { type: "facts", facts: [{ label: "Where", value: NONE }] })).toBeUndefined();
    });

    it("the whole card when only dividers and empty lists are left: it would hide the message", async () => {
      expect(await cardOf({ type: "divider" }, { type: "list", items: NONE })).toBeUndefined();
    });

    it("but not a divider or an empty list beside something to read", async () => {
      expect(await cardOf({ type: "heading", text: "Today" }, { type: "divider" }, { type: "list", items: NONE })).toEqual({
        v: 1,
        blocks: [{ type: "heading", text: "Today" }, { type: "divider" }, { type: "list", items: [] }],
      });
    });

    it("but posts nothing at all when the message has no text and no card with something in it", async () => {
      const { posted, run } = setup();
      const nothing = new Error("Nothing to post: the message came out empty");
      await expect(run({ room: ROOM, text: NONE })).rejects.toThrow(nothing);
      await expect(run({ room: ROOM, text: NONE, card: { v: 1, blocks: [{ type: "heading", text: NONE }, { type: "divider" }] } })).rejects.toThrow(nothing);
      expect(posted).toEqual([]);
    });

    it("and still numbers a bad list as it was written", async () => {
      const many = "{{#each long.many}}{{this}}\n{{/each}}";
      await expect(cardOf({ type: "text", text: NONE }, { type: "list", items: many })).rejects.toThrow("The list in block 2 of the card has more than 50 items");
    });
  });

  describe("a message whose text filled to nothing", () => {
    const NONE = "{{#each appointments.none}}{{this}}\n{{/each}}";
    const bodyOf = async (...blocks: NonNullable<Params["card"]>["blocks"]) => {
      const { posted, run } = setup();
      await run({ room: ROOM, text: NONE, card: { v: 1, blocks } });
      expect(posted[0]![1].card).toBeDefined();
      return posted[0]![1].body;
    };

    it("has the card's own words as its body: plain text escaped, Markdown as it is", async () => {
      const body = await bodyOf(
        { type: "heading", text: "Today (*busy*)\n\n    really" },
        { type: "text", text: "**On today**" },
        { type: "divider" },
        { type: "facts", facts: [{ label: "Where?", value: "St. Mary's" }, { label: "With", value: "{{#each appointments.items}}{{this.title}} {{/each}}" }] },
        { type: "list", items: EACH },
        { type: "list", items: NONE },
      );
      expect(body).toBe(
        "Today \\(\\*busy\\*\\) really\n\n**On today**\n\nWhere?: St\\. Mary's\nWith: Dentist \\*Piano\\* lesson\n\n- 9:00 AM Dentist\n- 4:00 PM \\*Piano\\* lesson",
      );
    });

    it("is cut at the end of a line when the card is longer than a body may be", async () => {
      // Each takes twice its length once escaped.
      const body = await bodyOf(...Array.from({ length: 50 }, () => ({ type: "heading" as const, text: "*".repeat(200) })));
      expect(body.length).toBeLessThanOrEqual(MAX_BODY_LENGTH);
      expect(body.split("\n\n").slice(0, -1).every((line) => line === "\\*".repeat(200))).toBe(true);
      expect(body.endsWith("\n\n…")).toBe(true);
    });
  });

  it.each([
    ["more than 50 items", "{{#each long.many}}{{this}}\n{{/each}}", "The list in block 1 of the card has more than 50 items"],
    ["an item that is too long", "{{long.word}}{{long.word}}", "The list in block 1 of the card has an item longer than 1000 characters"],
  ])("refuses a list with %s after filling, and posts nothing", async (_name, items, message) => {
    const { posted, run } = setup();
    await expect(run({ room: ROOM, text: "Hi", card: list(items) })).rejects.toThrow(new Error(message));
    expect(posted).toEqual([]);
  });

  it("refuses a card that is too big after filling", async () => {
    const { posted, run } = setup();
    // The template is exactly at the limit; as a list, its 40 lines take a little more JSON.
    const cardWith = (last: string) => ({
      v: 1 as const,
      blocks: [...["x".repeat(4000), "x".repeat(4000), "x".repeat(4000), last].map((text) => ({ type: "text" as const, text })), { type: "list" as const, items: "x\n".repeat(40) }],
    });
    const card = cardWith("x".repeat(16_000 - JSON.stringify(cardWith("")).length));
    expect(postMessage.params.safeParse({ room: ROOM, text: "Hi", card }).success).toBe(true);
    await expect(run({ room: ROOM, text: "Hi", card })).rejects.toThrow(/^The card can't be posted: A card may be at most 16000 characters/);
    expect(posted).toEqual([]);
  });
});

describe("postMessage's settings", () => {
  const ok = (params: Params) => postMessage.params.safeParse(params).success;

  it("need a room and a message", () => {
    expect(ok({ room: ROOM, text: "Hi" })).toBe(true);
    expect(ok({ room: "Family", text: "Hi" })).toBe(false);
    expect(ok({ room: ROOM, text: "  " })).toBe(false);
    expect(ok({ room: ROOM, text: "x".repeat(16_001) })).toBe(false);
  });

  it("hold a card's template to the card's limits", () => {
    expect(ok({ room: ROOM, text: "Hi", card: { v: 1, blocks: [] } })).toBe(false);
    expect(ok({ room: ROOM, text: "Hi", card: { v: 1, blocks: [{ type: "heading", text: "x".repeat(201) }] } })).toBe(false);
    expect(ok({ room: ROOM, text: "Hi", card: list("x".repeat(4000)) })).toBe(true);
    expect(ok({ room: ROOM, text: "Hi", card: list("x".repeat(4001)) })).toBe(false);
    const text = { type: "text" as const, text: "x".repeat(4000) };
    expect(ok({ room: ROOM, text: "Hi", card: { v: 1, blocks: [text, text, text] } })).toBe(true);
    expect(ok({ room: ROOM, text: "Hi", card: { v: 1, blocks: [text, text, text, text] } })).toBe(false);
  });
});
