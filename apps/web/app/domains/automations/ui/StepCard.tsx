import { Box, Text } from "@chakra-ui/react";

/** `name` is what later steps call an action's result. */
export type StepCardData = { name?: string; title: string; summary: string | null; problem: string | null };

/** What a card on the canvas says: the step, its settings in a line, or what is wrong with them. */
export default function StepCard({ label, data: { name, title, summary, problem } }: { label: string; data: StepCardData }) {
  return (
    <Box
      as="button"
      display="block"
      textAlign="start"
      borderWidth="1px"
      borderColor={problem ? "border.error" : "border.emphasized"}
      rounded="md"
      bg="bg.panel"
      px="4"
      py="3"
      w="60"
      cursor="pointer"
    >
      <Text fontSize="xs" color="fg.muted">
        {name ? `${label} · ${name}` : label}
      </Text>
      <Text fontWeight="medium">{title}</Text>
      {problem ? (
        <Text fontSize="xs" color="fg.error" lineClamp="3" overflowWrap="anywhere">
          {problem}
        </Text>
      ) : (
        summary && (
          <Text fontSize="xs" color="fg.muted" lineClamp="3" overflowWrap="anywhere">
            {summary}
          </Text>
        )
      )}
    </Box>
  );
}
