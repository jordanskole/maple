import { Button, Heading, Spinner, Stack, Switch, Text } from "@chakra-ui/react";
import { PERMISSIONS, type AutomationDetail } from "@maple/schema";
import { RequirePermission, useSession } from "~/domains/identity";
import ErrorAlert from "~/lib/ErrorAlert";
import { readError } from "~/lib/readError";
import { describeParams, describeTrigger, labelOf, scheduleOf, useAutomation, useRuns } from "@maple/automations";
import { useRunNow, useSetEnabled } from "../hooks/mutations";
import { useRoomName } from "../hooks/useRoomName";
import RunList from "./RunList";

export default function AutomationPage({ id }: { id: string }) {
  return (
    <RequirePermission permission={PERMISSIONS.READ_AUTOMATION_HOUSEHOLD}>
      {/* Keyed, so nothing of one automation's page carries over to the next. */}
      <LoadedAutomation key={id} id={id} />
    </RequirePermission>
  );
}

function LoadedAutomation({ id }: { id: string }) {
  const automation = useAutomation(id);
  const { message } = readError(automation.error);
  return (
    <Stack direction="column" gap="6" p={{ base: "4", md: "6" }} maxW="4xl" mx="auto">
      {message && (
        <ErrorAlert message={message}>
          <Button size="xs" variant="outline" loading={automation.isFetching} onClick={() => void automation.refetch()}>
            Retry
          </Button>
        </ErrorAlert>
      )}
      {!automation.data && !message && <Spinner aria-label="Loading the automation" />}
      {automation.data && <Automation automation={automation.data} />}
    </Stack>
  );
}

function Automation({ automation: { id, name, enabled, config } }: { automation: AutomationDetail }) {
  const { can } = useSession();
  const { runs, watch } = useRuns(id);
  const setEnabled = useSetEnabled(id);
  const runNow = useRunNow(id, watch);
  const roomName = useRoomName();
  const schedule = scheduleOf(config.trigger);

  return (
    <>
      <Stack direction="column" gap="3">
        <Stack direction="row" wrap="wrap" justify="space-between" align="center" gap="3">
          <Heading as="h1" size="lg">
            {name}
          </Heading>
          {can(PERMISSIONS.CREATE_AUTOMATION_HOUSEHOLD) && (
            <Stack direction="row" align="center" gap="4">
              <Switch.Root checked={enabled} disabled={setEnabled.isPending} onCheckedChange={({ checked }) => setEnabled.send(checked)}>
                <Switch.HiddenInput role="switch" />
                <Switch.Control />
                <Switch.Label>{enabled ? "On" : "Off"}</Switch.Label>
              </Switch.Root>
              {/* A run by hand stands in for the schedule, so only a schedule has one. It works while off, to try it first. */}
              {schedule && (
                <Button variant="outline" disabled={runNow.isPending} onClick={() => runNow.send(undefined)}>
                  Run now
                </Button>
              )}
            </Stack>
          )}
        </Stack>
        <Text>{describeTrigger(config.trigger)}</Text>
        <Stack direction="column" gap="1">
          {config.actions.map(({ order, action }) => (
            <Stack key={order} direction="row" wrap="wrap" gap="3">
              <Text fontWeight="medium">{`${order + 1}. ${labelOf("action", action.type)}`}</Text>
              <Text color="fg.muted" lineClamp="3" overflowWrap="anywhere">
                {describeParams(action, roomName)}
              </Text>
            </Stack>
          ))}
        </Stack>
      </Stack>
      <RunList runs={runs} timeZone={schedule?.timeZone} />
    </>
  );
}
