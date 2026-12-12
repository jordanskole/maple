import { Button, Collapsible, Stack, Text } from "@chakra-ui/react";
import type { TeamMember } from "@maple/schema";
import { useRestoreMember } from "@maple/team";
import { IconChevronRight } from "@tabler/icons-react";
import { useSession } from "~/domains/identity";
import { memberActions } from "../hooks/memberActions";
import { readError } from "~/lib/readError";
import { teamHeading } from "../hooks/teamHeading";
import ErrorAlert from "~/lib/ErrorAlert";

/** People who were removed, folded away until asked for. */
export default function RemovedMembers({ members }: { members: TeamMember[] }) {
  return (
    <Collapsible.Root>
      <Collapsible.Trigger asChild>
        <Button variant="ghost" size="sm">
          <Collapsible.Indicator transition="transform 0.2s" _open={{ transform: "rotate(90deg)" }}>
            <IconChevronRight size="16" />
          </Collapsible.Indicator>
          Removed ({members.length})
        </Button>
      </Collapsible.Trigger>
      <Collapsible.Content>
        <Stack as="ul" listStyleType="none" direction="column" gap="0">
          {members.map((member) => (
            <RemovedMember key={member.id} member={member} />
          ))}
        </Stack>
      </Collapsible.Content>
    </Collapsible.Root>
  );
}

function RemovedMember({ member }: { member: TeamMember }) {
  const { session } = useSession();
  const restore = useRestoreMember();
  const { message } = readError(restore.error);

  return (
    <Stack as="li" direction="column" gap="2" py="3" borderBottomWidth="1px">
      <Stack direction="row" justify="space-between" align="center" gap="3">
        <Text color="fg.muted" minW="0" overflowWrap="anywhere">
          {member.displayName}
        </Text>
        {memberActions(session, member).includes("restore") && (
          <Button
            size="xs"
            variant="outline"
            aria-label={`Restore ${member.displayName}`}
            loading={restore.isPending}
            onClick={() => restore.mutate({ id: member.id }, { onSuccess: () => teamHeading()?.focus() })}
          >
            Restore
          </Button>
        )}
      </Stack>
      {message && <ErrorAlert message={message} />}
    </Stack>
  );
}
