import { Button, Collapsible, Stack, Text } from "@chakra-ui/react";
import type { AutomationRun } from "@maple/schema";
import { IconChevronRight } from "@tabler/icons-react";
import { formatDuration, formatTime } from "../hooks/describe";
import ActionResult from "./ActionResult";
import StatusBadge from "./StatusBadge";

/** One run, opening to show what each action did. */
export default function RunItem({ run, timeZone, defaultOpen }: { run: AutomationRun; timeZone?: string; defaultOpen: boolean }) {
  // An action's failure is shown with the action.
  const ownError = run.actions.some((action) => action.error) ? null : run.error;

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
        <Stack direction="column" gap="4" ps={{ base: "4", md: "10" }} pe="2" pt="1" pb="4">
          {ownError && <Text color="fg.error">{ownError}</Text>}
          {run.actions.map((action) => (
            <Stack key={action.position} direction="column" gap="1">
              <Stack direction="row" gap="3" align="center">
                <Text fontWeight="medium">{action.type}</Text>
                <StatusBadge status={action.status} />
                {action.startedAt && (
                  <Text fontSize="sm" color="fg.muted">
                    {action.finishedAt
                      ? formatDuration(action.startedAt, action.finishedAt)
                      : `since ${formatTime(action.startedAt, timeZone, "time")}`}
                  </Text>
                )}
              </Stack>
              <ActionResult action={action} />
            </Stack>
          ))}
        </Stack>
      </Collapsible.Content>
    </Collapsible.Root>
  );
}
