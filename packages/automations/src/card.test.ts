import { registries } from "@maple/library";
import { expect, it } from "vitest";
import { addBlock, BLOCK_LABELS, BLOCK_TYPES, isDroppedFact, moveBlock, removeBlock, setBlock } from "./card.js";

it("starts a card with its first block, and ends it with its last", () => {
  const card = addBlock(undefined, "heading");
  expect(card).toEqual({ v: 1, blocks: [{ type: "heading", text: "" }] });
  // The schema needs at least one block, so a card without any is no card.
  expect(removeBlock(card, 0)).toBeUndefined();
});

it("makes every type of block in a shape the action takes", () => {
  const params = registries.actions.get("postMessage")!.params;
  for (const type of BLOCK_TYPES) {
    const card = addBlock(undefined, type);
    expect(params.safeParse({ room: "01a252f3-3503-7000-8000-000000000001", text: "x", card }).success).toBe(true);
  }
  expect(BLOCK_TYPES.map((type) => BLOCK_LABELS[type])).toEqual(["Heading", "Text", "Facts", "List", "Divider"]);
});

it("moves, changes and removes a block, leaving the others", () => {
  const card = addBlock(addBlock(addBlock(undefined, "heading"), "divider"), "list");
  const types = (of: typeof card | undefined) => of?.blocks.map((block) => block.type);
  expect(types(moveBlock(card, 2, 0))).toEqual(["list", "heading", "divider"]);
  expect(types(moveBlock(card, 0, 1))).toEqual(["divider", "heading", "list"]);
  expect(types(removeBlock(card, 1))).toEqual(["heading", "list"]);
  expect(setBlock(card, 0, { type: "heading", text: "Hi" }).blocks).toEqual([{ type: "heading", text: "Hi" }, { type: "divider" }, { type: "list", items: "" }]);
});

it.each([
  ["", "9:00", true],
  [" ", "9:00", true],
  ["When", "9:00", false],
  ["When", "", false],
  ["", "", false],
])("a fact %j: %j is left out of the message for want of a label: %s", (label, value, dropped) => {
  expect(isDroppedFact({ label, value })).toBe(dropped);
});
