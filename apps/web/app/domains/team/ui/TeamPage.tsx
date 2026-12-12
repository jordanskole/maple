import { Button, Heading, Spinner, Stack, Text } from "@chakra-ui/react";
import { MANAGE_PERMISSIONS, PERMISSIONS, type TeamMember } from "@maple/schema";
import { useMembers } from "@maple/team";
import { useState } from "react";
import { RequirePermission, useSession } from "~/domains/identity";
import { readError } from "~/lib/readError";
import { TEAM_HEADING_ID } from "../hooks/teamHeading";
import AddPersonDialog from "./AddPersonDialog";
import ErrorAlert from "~/lib/ErrorAlert";
import MemberDialog, { type DialogAction } from "./MemberDialog";
import MemberRow from "./MemberRow";
import RemovedMembers from "./RemovedMembers";

export default function TeamPage() {
  return (
    <RequirePermission permission={PERMISSIONS.READ_MEMBER_HOUSEHOLD}>
      <Team />
    </RequirePermission>
  );
}

type OpenDialog = { action: "add" } | { action: DialogAction; member: TeamMember };

function Team() {
  const { can } = useSession();
  const members = useMembers();
  // The dialogs belong to the page, not a row: the list refreshes under them, and a row can go while a new password shows.
  const [dialog, setDialog] = useState<OpenDialog | null>(null);
  const close = () => setDialog(null);

  const { message } = readError(members.error);
  const present = members.data?.filter((member) => member.removedAt === null);
  const removed = members.data?.filter((member) => member.removedAt !== null) ?? [];

  return (
    <Stack direction="column" gap="6" p={{ base: "4", md: "6" }} maxW="4xl" mx="auto">
      <Stack direction="row" wrap="wrap" justify="space-between" align="center" gap="3">
        <Heading as="h1" size="lg" id={TEAM_HEADING_ID} tabIndex={-1} outline="none">
          Team
        </Heading>
        {MANAGE_PERMISSIONS.add.every(can) && <Button onClick={() => setDialog({ action: "add" })}>Add person</Button>}
      </Stack>

      {message && (
        <ErrorAlert message={message}>
          <Button size="xs" variant="outline" loading={members.isFetching} onClick={() => void members.refetch()}>
            Retry
          </Button>
        </ErrorAlert>
      )}
      {!members.data && !message && <Spinner aria-label="Loading people" />}

      {present?.length === 0 && <Text color="fg.muted">There is nobody here yet.</Text>}
      {present && present.length > 0 && (
        <Stack as="ul" listStyleType="none" direction="column" gap="0" borderTopWidth="1px">
          {present.map((member) => (
            <MemberRow key={member.id} member={member} onAction={(action) => setDialog({ action, member })} />
          ))}
        </Stack>
      )}
      {removed.length > 0 && <RemovedMembers members={removed} />}

      {dialog?.action === "add" && <AddPersonDialog onClose={close} />}
      {dialog && dialog.action !== "add" && <MemberDialog action={dialog.action} member={dialog.member} onClose={close} />}
    </Stack>
  );
}
