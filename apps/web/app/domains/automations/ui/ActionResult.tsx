import { Box, Button, Stack, Text } from "@chakra-ui/react";
import { describeOutcome } from "@maple/automations";
import { registries } from "@maple/library";
import type { AutomationRun } from "@maple/schema";
import { useState } from "react";

const summaryOf = (output: unknown): string | null => {
  const summary = (output as { summary?: unknown } | null)?.summary;
  return typeof summary === "string" ? summary : null;
};

/** What an action gave back: its `summary` with the rest behind a toggle, or all of it when it has none. */
export default function ActionResult({ action: { type, output, error } }: { action: AutomationRun["actions"][number] }) {
  const [open, setOpen] = useState(false);
  if (error) return <Text color="fg.error">{error}</Text>;
  if (output === null || output === undefined) return null;
  const summary = summaryOf(output) ?? describeOutcome(type);

  return (
    <Stack direction="column" gap="1" align="flex-start">
      {summary && <Text>{summary}</Text>}
      {(open || !summary) && (
        <Box as="pre" fontSize="xs" fontFamily="mono" bg="bg.subtle" rounded="md" p="3" maxW="full" overflowX="auto">
          {JSON.stringify(output, null, 2)}
        </Box>
      )}
      {/* Says where the data is from, which some sources ask for. */}
      <Text fontSize="xs" color="fg.muted">
        {registries.actions.get(type)?.description}
      </Text>
      {summary && (
        <Button size="xs" variant="plain" px="0" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? "Hide details" : "Show details"}
        </Button>
      )}
    </Stack>
  );
}
