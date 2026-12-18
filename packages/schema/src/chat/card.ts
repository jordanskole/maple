import { z } from "zod";

/** The most a card may take once written as JSON. */
export const MAX_CARD_LENGTH = 16_000;

/** The most characters each text of a card may have, and the most facts in a block, items in a list and blocks in a card. */
export const CARD_LIMITS = { heading: 200, text: 4000, factLabel: 100, factValue: 500, facts: 20, listItem: 1000, listItems: 50, blocks: 50 } as const;

const Short = (max: number) => z.string().min(1).max(max);

/** One piece of a card. Stored for good, so a block's fields are only ever added to. */
export const CardBlockSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("heading"), text: Short(CARD_LIMITS.heading) }),
  /** Markdown, as a message body is. */
  z.object({ type: z.literal("text"), text: Short(CARD_LIMITS.text) }),
  z.object({
    type: z.literal("facts"),
    facts: z.array(z.object({ label: Short(CARD_LIMITS.factLabel), value: Short(CARD_LIMITS.factValue) })).min(1).max(CARD_LIMITS.facts),
  }),
  z.object({ type: z.literal("list"), items: z.array(Short(CARD_LIMITS.listItem)).max(CARD_LIMITS.listItems) }),
  z.object({ type: z.literal("divider") }),
]);
export type CardBlock = z.infer<typeof CardBlockSchema>;

/** A card made of these blocks, with the limits every card has. For `CardSchema`, and for a card still being written. */
export function cardSchemaOf<B extends z.ZodType>(block: B) {
  return z
    .object({ v: z.literal(1), blocks: z.array(block).min(1).max(CARD_LIMITS.blocks) })
    .refine((card) => JSON.stringify(card).length <= MAX_CARD_LENGTH, `A card may be at most ${MAX_CARD_LENGTH} characters as JSON`);
}

/** A small structured message from an agent or an automation, shown in place of the message's Markdown `body`. `v` is the card format's version. */
export const CardSchema = cardSchemaOf(CardBlockSchema);
export type Card = z.infer<typeof CardSchema>;
