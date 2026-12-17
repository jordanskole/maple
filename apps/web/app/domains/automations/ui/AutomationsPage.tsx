import { Badge, Button, EmptyState, Heading, Link as ChakraLink, Spinner, Stack, Text } from "@chakra-ui/react";
import { PERMISSIONS } from "@maple/schema";
import { Link } from "@tanstack/react-router";
import { IconTopologyStar3 } from "@tabler/icons-react";
import { RequirePermission, useSession } from "~/domains/identity";
import ErrorAlert from "~/lib/ErrorAlert";
import { readError } from "~/lib/readError";
import { formatTime } from "@maple/automations";
import { useAutomations } from "../hooks/queries";
import StatusBadge from "./StatusBadge";

export default function AutomationsPage() {
  return (
    <RequirePermission permission={PERMISSIONS.READ_AUTOMATION_HOUSEHOLD}>
      <AutomationsList />
    </RequirePermission>
  );
}

function AutomationsList() {
  const { can } = useSession();
  const automations = useAutomations();
  const { message } = readError(automations.error);
  const canCreate = can(PERMISSIONS.CREATE_AUTOMATION_HOUSEHOLD);

  return (
    <Stack direction="column" gap="6" p={{ base: "4", md: "6" }} maxW="4xl" mx="auto">
      <Stack direction="row" justify="space-between" align="center">
        <Heading size="lg">Automations</Heading>
        {canCreate && (
          <Button asChild>
            <Link to="/automations/new">New automation</Link>
          </Button>
        )}
      </Stack>

      {message && (
        <ErrorAlert message={message}>
          <Button size="xs" variant="outline" loading={automations.isFetching} onClick={() => void automations.refetch()}>
            Retry
          </Button>
        </ErrorAlert>
      )}
      {!automations.data && !message && <Spinner aria-label="Loading automations" />}

      {automations.data?.length === 0 && (
        <EmptyState.Root>
          <EmptyState.Content>
            <EmptyState.Indicator>
              <IconTopologyStar3 />
            </EmptyState.Indicator>
            <EmptyState.Title>No automations yet</EmptyState.Title>
            <EmptyState.Description>
              Automations run actions when something happens in the house.
            </EmptyState.Description>
          </EmptyState.Content>
        </EmptyState.Root>
      )}

      {automations.data && automations.data.length > 0 && (
        <Stack as="ul" listStyleType="none" direction="column" gap="0" borderTopWidth="1px">
          {automations.data.map(({ id, name, enabled, lastRun }) => (
            <Stack as="li" key={id} direction="row" wrap="wrap" align="center" gap="3" py="3" borderBottomWidth="1px">
              <ChakraLink asChild fontWeight="medium" flex="1" minW="40">
                <Link to="/automations/$id" params={{ id }}>
                  {name}
                </Link>
              </ChakraLink>
              {lastRun ? (
                <Stack direction="row" align="center" gap="2">
                  <Text fontSize="sm" color="fg.muted">
                    {formatTime(lastRun.startedAt)}
                  </Text>
                  <StatusBadge status={lastRun.status} />
                </Stack>
              ) : (
                <Text fontSize="sm" color="fg.muted">
                  Never run
                </Text>
              )}
              <Badge variant={enabled ? "solid" : "outline"}>{enabled ? "On" : "Off"}</Badge>
            </Stack>
          ))}
        </Stack>
      )}
    </Stack>
  );
}
