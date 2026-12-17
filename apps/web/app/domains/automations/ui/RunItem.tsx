import { Box, Button, Collapsible, Text } from "@chakra-ui/react";
import type { AutomationRun } from "@maple/schema";
import { IconChevronRight } from "@tabler/icons-react";
import { formatTime } from "@maple/automations";
import RunTimeline from "./RunTimeline";
import StatusBadge from "./StatusBadge";

/** One run, opening to show its steps. */
export default function RunItem({ run, timeZone, defaultOpen }: { run: AutomationRun; timeZone?: string; defaultOpen: boolean }) {
  return (
    <Collapsible.Root as="li" defaultOpen={defaultOpen} lazyMount unmountOnExit borderBottomWidth="1px">
      <Collapsible.Trigger asChild>
        <Button variant="ghost" w="full" justifyContent="flex-start" gap="3" px="2">
          <Collapsible.Indicator transition="transform 0.2s" _open={{ transform: "rotate(90deg)" }}>
            <IconChevronRight />
          </Collapsible.Indicator>
          <Text>{formatTime(run.startedAt, timeZone)}</Text>
          <StatusBadge status={run.status} />
        </Button>
      </Collapsible.Trigger>
      <Collapsible.Content>
        <Box ps={{ base: "4", md: "10" }} pe="2" pt="3" pb="4">
          <RunTimeline run={run} timeZone={timeZone} />
        </Box>
      </Collapsible.Content>
    </Collapsible.Root>
  );
}
