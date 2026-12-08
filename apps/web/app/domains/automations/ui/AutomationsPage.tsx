import { Button, EmptyState, Heading, Spinner, Stack, Text } from "@chakra-ui/react";
import { PERMISSIONS } from "@maple/schema";
import { Link } from "@tanstack/react-router";
import { IconTopologyStar3 } from "@tabler/icons-react";
import { RequirePermission, useSession } from "~/domains/identity";
import { useAutomations } from "../hooks/useAutomations";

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
  const canCreate = can(PERMISSIONS.CREATE_AUTOMATION_HOUSEHOLD);

  return (
    <Stack direction="column" gap="6" p="6" maxW="4xl" mx="auto">
      <Stack direction="row" justify="space-between" align="center">
        <Heading size="lg">Automations</Heading>
        {canCreate && (
          <Button asChild>
            <Link to="/automations/new">New automation</Link>
          </Button>
        )}
      </Stack>

      {automations.isPending && <Spinner />}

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

      {automations.data?.map((automation) => (
        <Text key={automation.id}>{automation.name}</Text>
      ))}
    </Stack>
  );
}
