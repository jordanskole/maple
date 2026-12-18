import { Box, IconButton, Stack, Text, type IconButtonProps } from "@chakra-ui/react";
import { BLOCK_LABELS, problemAt, problemsUnder, type CardBlockParams, type SettingsProblem } from "@maple/automations";
import type { AvailableResults } from "@maple/schema";
import { IconArrowDown, IconArrowUp, IconTrash } from "@tabler/icons-react";
import FactsEditor from "./FactsEditor";
import ResultTextInput from "./ResultTextInput";

const LIST_HELP =
  "Each line is one item. To get an item for each thing in a list, such as each appointment, choose “Repeat for each…” from the menu. What you write between {{#each …}} and {{/each}} is written once for each. Keep the line break before {{/each}}: it puts each on a line of its own.";

const ToolButton = (props: IconButtonProps) => <IconButton variant="ghost" size="sm" minW={{ base: "11", md: "9" }} minH={{ base: "11", md: "9" }} {...props} />;

/** One block of a card: what it holds, and the buttons that move and remove it. */
export default function CardBlockEditor({
  blockKey,
  block,
  index,
  count,
  problems,
  results,
  onChange,
  onMove,
  onRemove,
}: {
  /** Finds the block for the focus, wherever it has moved to. */
  blockKey: number;
  block: CardBlockParams;
  index: number;
  count: number;
  problems: SettingsProblem[];
  results: AvailableResults;
  onChange: (block: CardBlockParams) => void;
  onMove: (to: number) => void;
  onRemove: () => void;
}) {
  const number = index + 1;
  const label = BLOCK_LABELS[block.type];
  return (
    <Box data-block={blockKey} role="group" aria-label={`Block ${number} of ${count}: ${label}`} tabIndex={-1} borderWidth="1px" rounded="md" p="3">
      <Stack direction="row" align="center" gap="0">
        <Text flex="1" fontWeight="medium">
          {number}. {label}
        </Text>
        <ToolButton data-move="up" aria-label={`Move block ${number} up`} disabled={index === 0} onClick={() => onMove(index - 1)}>
          <IconArrowUp />
        </ToolButton>
        <ToolButton data-move="down" aria-label={`Move block ${number} down`} disabled={number === count} onClick={() => onMove(index + 1)}>
          <IconArrowDown />
        </ToolButton>
        <ToolButton aria-label={`Remove block ${number}`} onClick={onRemove}>
          <IconTrash />
        </ToolButton>
      </Stack>
      {(block.type === "heading" || block.type === "text") && (
        <ResultTextInput
          label={label}
          place={`${label}, block ${number}`}
          value={block.text}
          multiline={block.type === "text"}
          results={results}
          problem={problemAt(problems, "text")}
          onChange={(text) => onChange({ ...block, text })}
        />
      )}
      {block.type === "list" && (
        <ResultTextInput
          label="Items"
          place={`Items, block ${number}`}
          value={block.items}
          multiline
          linePerItem
          results={results}
          problem={problemAt(problems, "items")}
          help={LIST_HELP}
          onChange={(items) => onChange({ ...block, items })}
        />
      )}
      {block.type === "facts" && (
        <FactsEditor
          facts={block.facts}
          blockNumber={number}
          problems={problemsUnder(problems, "facts")}
          results={results}
          onChange={(facts) => onChange({ ...block, facts })}
        />
      )}
    </Box>
  );
}
