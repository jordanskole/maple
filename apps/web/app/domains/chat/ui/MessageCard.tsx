import { Card as ChakraCard, DataList, Heading, List, Separator, Stack } from "@chakra-ui/react";
import type { Card, CardBlock } from "@maple/schema";
import MessageText from "./MessageText";

function Block({ block }: { block: CardBlock }) {
  switch (block.type) {
    case "heading":
      // Plain text: a card's heading is not a heading of the page, and must not break the room's outline.
      return (
        <Heading as="p" size="sm" overflowWrap="anywhere">
          {block.text}
        </Heading>
      );
    case "text":
      return <MessageText body={block.text} />;
    case "facts":
      return (
        <DataList.Root orientation="vertical" size="sm">
          {block.facts.map((fact, index) => (
            <DataList.Item key={index} minW="0">
              <DataList.ItemLabel overflowWrap="anywhere">{fact.label}</DataList.ItemLabel>
              <DataList.ItemValue overflowWrap="anywhere">{fact.value}</DataList.ItemValue>
            </DataList.Item>
          ))}
        </DataList.Root>
      );
    case "list":
      if (block.items.length === 0) return null;
      return (
        <List.Root variant="marker" ps="4" gap="1" minW="0">
          {block.items.map((item, index) => (
            <List.Item key={index} overflowWrap="anywhere">
              <MessageText body={item} />
            </List.Item>
          ))}
        </List.Root>
      );
    case "divider":
      return <Separator />;
  }
}

/** A card an automation posted: its blocks in order. Everything is untrusted text, and never wider than the screen. */
export default function MessageCard({ card }: { card: Card }) {
  return (
    <ChakraCard.Root size="sm" variant="outline" minW="0" maxW="full">
      <ChakraCard.Body>
        <Stack direction="column" gap="2" minW="0">
          {card.blocks.map((block, index) => (
            <Block key={index} block={block} />
          ))}
        </Stack>
      </ChakraCard.Body>
    </ChakraCard.Root>
  );
}
