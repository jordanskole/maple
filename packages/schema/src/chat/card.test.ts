import { describe, expect, it } from "vitest";
import { CardBlockSchema, CardSchema } from "./card.js";

/** Loose on purpose: some tests build blocks the schema must refuse. */
type Block = { type: string; [key: string]: string | string[] | { label: string; value: string }[] };
const card = (blocks: Block[]) => ({ v: 1, blocks });

describe("CardSchema", () => {
  it("parses each block type", () => {
    const blocks: Block[] = [
      { type: "heading", text: "Today" },
      { type: "text", text: "**Dentist** at 9" },
      { type: "facts", facts: [{ label: "When", value: "9 AM" }] },
      { type: "list", items: ["a", "b"] },
      { type: "list", items: [] },
      { type: "divider" },
    ];
    expect(CardSchema.parse(card(blocks))).toEqual(card(blocks));
  });

  it("refuses an empty card, an unknown block and a wrong version", () => {
    expect(CardSchema.safeParse(card([])).success).toBe(false);
    expect(CardSchema.safeParse(card([{ type: "image", src: "x" }])).success).toBe(false);
    expect(CardSchema.safeParse({ v: 2, blocks: [{ type: "divider" }] }).success).toBe(false);
    expect(CardSchema.safeParse(card(Array.from({ length: 51 }, () => ({ type: "divider" })))).success).toBe(false);
  });

  it("refuses blocks with empty or over-long parts", () => {
    expect(CardBlockSchema.safeParse({ type: "heading", text: "" }).success).toBe(false);
    expect(CardBlockSchema.safeParse({ type: "heading", text: "x".repeat(201) }).success).toBe(false);
    expect(CardBlockSchema.safeParse({ type: "text", text: "x".repeat(4001) }).success).toBe(false);
    expect(CardBlockSchema.safeParse({ type: "facts", facts: [] }).success).toBe(false);
    expect(CardBlockSchema.safeParse({ type: "facts", facts: Array.from({ length: 21 }, () => ({ label: "a", value: "b" })) }).success).toBe(false);
    expect(CardBlockSchema.safeParse({ type: "facts", facts: [{ label: "x".repeat(101), value: "b" }] }).success).toBe(false);
    expect(CardBlockSchema.safeParse({ type: "facts", facts: [{ label: "a", value: "x".repeat(501) }] }).success).toBe(false);
    expect(CardBlockSchema.safeParse({ type: "list", items: [""] }).success).toBe(false);
    expect(CardBlockSchema.safeParse({ type: "list", items: Array.from({ length: 51 }, () => "a") }).success).toBe(false);
  });

  it("refuses a card over 16,000 characters as JSON", () => {
    const text = (n: number) => ({ type: "text", text: "x".repeat(n) });
    expect(CardSchema.safeParse(card([text(4000), text(4000), text(4000), text(3800)])).success).toBe(true);
    expect(CardSchema.safeParse(card([text(4000), text(4000), text(4000), text(4000)])).success).toBe(false);
  });
});
