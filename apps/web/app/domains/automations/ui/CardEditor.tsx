import { Button, Fieldset, Stack } from "@chakra-ui/react";
import {
  addBlock,
  BLOCK_LABELS,
  BLOCK_TYPES,
  moveBlock,
  problemAt,
  problemsUnder,
  removeBlock,
  setBlock,
  type BlockType,
  type CardParams,
  type SettingsProblem,
} from "@maple/automations";
import type { AvailableResults } from "@maple/schema";
import { IconPlus } from "@tabler/icons-react";
import { useRef } from "react";
import { useKeyedList } from "../hooks/useKeyedList";
import CardBlockEditor from "./CardBlockEditor";

/** Writes a card block by block. Without blocks there is no card, and the message is only its text. */
export default function CardEditor({
  title,
  value: card,
  problem,
  problems,
  results,
  onChange,
}: {
  title: string;
  value: CardParams | undefined;
  /** What is wrong with the card as a whole. */
  problem?: string;
  /** What is wrong inside the card, by its path from there: `blocks.0.text`. */
  problems: SettingsProblem[];
  results: AvailableResults;
  onChange: (card: CardParams | undefined) => void;
}) {
  const blocks = card?.blocks ?? [];
  const root = useRef<HTMLDivElement>(null);
  const list = useKeyedList(blocks.length, root);

  function add(type: BlockType) {
    const block = `[data-block="${list.next}"]`;
    list.add();
    // A divider has nothing to fill in.
    list.focusNext(type === "divider" ? block : `${block} :is(input, textarea)`);
    onChange(addBlock(card, type));
  }

  function remove(index: number) {
    if (!card) return;
    const neighbour = list.keys[index + 1] ?? list.keys[index - 1];
    list.remove(index);
    list.focusNext(neighbour === undefined ? "[data-add]" : `[data-block="${neighbour}"]`);
    onChange(removeBlock(card, index));
  }

  function move(from: number, to: number) {
    if (!card) return;
    // Stays on the same button, so it can be pressed again, until the block can't go further that way.
    const canGoOn = to > 0 && to < blocks.length - 1;
    const isUp = canGoOn ? to < from : to > 0;
    list.move(from, to);
    list.focusNext(`[data-block="${list.keys[from]}"] [data-move="${isUp ? "up" : "down"}"]`);
    onChange(moveBlock(card, from, to));
  }

  const error = problem ?? problemAt(problems, "blocks");
  return (
    <Fieldset.Root invalid={!!error}>
      <Fieldset.Legend>{title}</Fieldset.Legend>
      <Fieldset.HelperText>Optional. Chat shows the card instead of the message.</Fieldset.HelperText>
      <Stack ref={root} direction="column" gap="3">
        {blocks.map((block, index) => (
          <CardBlockEditor
            key={list.keys[index]}
            blockKey={list.keys[index]!}
            block={block}
            index={index}
            count={blocks.length}
            problems={problemsUnder(problems, `blocks.${index}`)}
            results={results}
            onChange={(next) => card && onChange(setBlock(card, index, next))}
            onMove={(to) => move(index, to)}
            onRemove={() => remove(index)}
          />
        ))}
        <Stack direction="row" wrap="wrap" gap="2">
          {BLOCK_TYPES.map((type) => (
            <Button
              key={type}
              data-add
              variant="outline"
              size="sm"
              minH={{ base: "11", md: "9" }}
              aria-label={`Add ${BLOCK_LABELS[type].toLowerCase()}`}
              onClick={() => add(type)}
            >
              <IconPlus aria-hidden />
              {BLOCK_LABELS[type]}
            </Button>
          ))}
        </Stack>
      </Stack>
      <Fieldset.ErrorText>{error}</Fieldset.ErrorText>
    </Fieldset.Root>
  );
}
