import type { CardParams } from "@maple/library";
import type { SettingValue } from "./settingsFields.js";

/** A card as a person writes it: a list is one text, split into items at its line breaks when the card is posted. */
export type { CardParams } from "@maple/library";
export type CardBlockParams = CardParams["blocks"][number];
export type BlockType = CardBlockParams["type"];
export type Fact = Extract<CardBlockParams, { type: "facts" }>["facts"][number];

/** What people call each type of block. */
export const BLOCK_LABELS: Record<BlockType, string> = { heading: "Heading", text: "Text", facts: "Facts", list: "List", divider: "Divider" };
/** In the order they are offered. */
export const BLOCK_TYPES: readonly BlockType[] = ["heading", "text", "facts", "list", "divider"];

/** `2 (List)`: which block, counted from 1. */
export const blockTitle = ({ type }: CardBlockParams, index: number) => `${index + 1} (${BLOCK_LABELS[type]})`;

/** The card in a step's settings. Only the functions below write one, so it has a card's shape. */
export const cardOf = (value: SettingValue | undefined) => value as CardParams | undefined;

export const newFact = (): Fact => ({ label: "", value: "" });

function newBlock(type: BlockType): CardBlockParams {
  switch (type) {
    case "heading":
    case "text":
      return { type, text: "" };
    case "facts":
      return { type, facts: [newFact()] };
    case "list":
      return { type, items: "" };
    case "divider":
      return { type };
  }
}

export function addBlock(card: CardParams | undefined, type: BlockType): CardParams {
  return { v: 1, blocks: [...(card?.blocks ?? []), newBlock(type)] };
}

/** Undefined when that was the last block: the message then has no card. */
export function removeBlock(card: CardParams, index: number): CardParams | undefined {
  const blocks = card.blocks.filter((_, i) => i !== index);
  return blocks.length === 0 ? undefined : { ...card, blocks };
}

export function moveBlock(card: CardParams, from: number, to: number): CardParams {
  return { ...card, blocks: moved(card.blocks, from, to) };
}

export function setBlock(card: CardParams, index: number, block: CardBlockParams): CardParams {
  return { ...card, blocks: card.blocks.map((each, i) => (i === index ? block : each)) };
}

/** The list with one item in another place. */
export function moved<T>(list: readonly T[], from: number, to: number): T[] {
  const rest = list.filter((_, i) => i !== from);
  return [...rest.slice(0, to), ...list.slice(from, from + 1), ...rest.slice(to)];
}

/** A value nobody will see: a fact without a label is left out when the card is posted. */
export const isDroppedFact = ({ label, value }: Fact) => label.trim() === "" && value.trim() !== "";
