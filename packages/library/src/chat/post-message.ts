import { CARD_LIMITS, CardBlockSchema, CardSchema, cardSchemaOf, defineAction, escapeMarkdown, MAX_BODY_LENGTH, SETTING_FORMATS, type Card, type CardBlock } from "@maple/schema";
import { z } from "zod";

const [heading, text, facts, list, divider] = CardBlockSchema.options;

/** Text that may fill to nothing, such as the appointments of a quiet day: `toCard` leaves it out. */
const MaybeBlank = (max: number) => z.string().max(max);

/**
 * A card as a person writes it: `CardSchema`, but with texts that may be blank, and each list written as one template,
 * filled in and then split into items at its line breaks. `format` says how a placeholder's value goes in
 * (`fillParams`): headings and facts are plain.
 */
const CardParamsSchema = cardSchemaOf(
  z.discriminatedUnion("type", [
    heading.extend({ text: MaybeBlank(CARD_LIMITS.heading) }),
    text.extend({ text: MaybeBlank(CARD_LIMITS.text).meta({ format: SETTING_FORMATS.markdown }) }),
    facts.extend({
      facts: z
        .array(z.object({ label: MaybeBlank(CARD_LIMITS.factLabel), value: MaybeBlank(CARD_LIMITS.factValue) }))
        .min(1)
        .max(CARD_LIMITS.facts),
    }),
    list.extend({ items: MaybeBlank(CARD_LIMITS.text).meta({ format: SETTING_FORMATS.markdownList }) }),
    divider,
  ]),
);
export type CardParams = z.output<typeof CardParamsSchema>;

const isBlank = (value: string) => value.trim() === "";

/** The block to post; null when nothing is left of it. A fact needs both its label and its value. An empty list is kept. */
function toBlock(block: CardParams["blocks"][number]): CardBlock | null {
  switch (block.type) {
    case "heading":
    case "text":
      return isBlank(block.text) ? null : block;
    case "facts": {
      const kept = block.facts.filter(({ label, value }) => !isBlank(label) && !isBlank(value));
      return kept.length === 0 ? null : { ...block, facts: kept };
    }
    case "list":
      return { ...block, items: block.items.split(/\r\n|\r|\n/).filter((line) => !isBlank(line)).map((line) => line.trim()) };
    case "divider":
      return block;
  }
}

/**
 * Why the filled-in card can't be posted, as a sentence for the run log. Only a list can pass the params and still be
 * wrong. `positions` are the blocks' numbers in the card as it was written.
 */
function problemWith({ issues: [issue] }: z.ZodError, positions: number[]): string {
  if (issue?.code === "too_big" && issue.path[2] === "items") {
    const where = `The list in block ${positions[Number(issue.path[1])]} of the card`;
    return issue.path.length === 3 ? `${where} has more than ${issue.maximum} items` : `${where} has an item longer than ${issue.maximum} characters`;
  }
  return `The card can't be posted: ${issue?.message}`;
}

/** False for a divider or an empty list, which show nothing by themselves. */
const hasContent = (block: CardBlock) => block.type !== "divider" && (block.type !== "list" || block.items.length > 0);

/**
 * The card to post, without what filled to nothing. Undefined when there is nothing left to read: chat shows a card
 * instead of the message's text, so an empty one would hide it.
 */
function toCard({ v, blocks }: CardParams): Card | undefined {
  const kept = blocks.flatMap((params, index) => {
    const block = toBlock(params);
    return block === null ? [] : [{ block, position: index + 1 }];
  });
  if (!kept.some(({ block }) => hasContent(block))) return undefined;
  const card = CardSchema.safeParse({ v, blocks: kept.map(({ block }) => block) });
  if (!card.success) throw new Error(problemWith(card.error, kept.map(({ position }) => position)));
  return card.data;
}

/** Plain text as Markdown on one line, which is how a card shows its headings and facts. */
const asLine = (plain: string) => escapeMarkdown(plain.trim().replace(/\s+/g, " "));

function blockToMarkdown(block: CardBlock): string {
  switch (block.type) {
    case "heading":
      return asLine(block.text);
    case "text":
      return block.text;
    case "facts":
      return block.facts.map(({ label, value }) => `${asLine(label)}: ${asLine(value)}`).join("\n");
    case "list":
      return block.items.map((item) => `- ${item}`).join("\n");
    case "divider":
      return "";
  }
}

/** The card's words as a message body, for notifications, screen readers, agents and anything that can't show cards. */
function toBody({ blocks }: Card): string {
  const body = blocks.map(blockToMarkdown).filter((text) => !isBlank(text)).join("\n\n");
  if (body.length <= MAX_BODY_LENGTH) return body;
  // At a line break, so no escape is cut in half. No line of a card is near the limit.
  const more = "\n\n…";
  return body.slice(0, body.lastIndexOf("\n", MAX_BODY_LENGTH - more.length)).trimEnd() + more;
}

const params = z.object({
  room: z.uuid().meta({ title: "Room", format: SETTING_FORMATS.room }),
  text: z
    .string()
    .trim()
    .min(1, "Write a message")
    .max(MAX_BODY_LENGTH)
    .meta({ title: "Message", format: SETTING_FORMATS.markdown, description: "Shown in notifications, and as the message when there's no card." }),
  card: CardParamsSchema.optional().meta({ title: "Card", format: SETTING_FORMATS.card }),
});

export const postMessage = defineAction({
  type: "postMessage",
  label: "Post a message",
  description: "Posts in a chat room, as the automation.",
  params,
  /** The text may fill to nothing, as a card's texts may: the card's words are then the body. */
  filledParams: params.extend({ text: z.string().trim().max(MAX_BODY_LENGTH) }),
  permission: "create:message@self",
  output: z.object({ messageId: z.uuid().meta({ title: "Message id" }) }),
  async run({ room, text, card: written }, ctx) {
    const card = written && toCard(written);
    const body = text || (card && toBody(card));
    if (!body) throw new Error("Nothing to post: the message came out empty");
    return ctx.household.postMessage(room, { body, ...(card && { card }) }, ctx.idempotencyKey);
  },
});
