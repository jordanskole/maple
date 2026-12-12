import { Text } from "@chakra-ui/react";
import type { TeamMember } from "@maple/schema";
import { useRemoveMember } from "@maple/team";
import { readError } from "../hooks/readError";
import TeamDialog from "./TeamDialog";

export default function RemoveDialog({ member, onClose }: { member: TeamMember; onClose: () => void }) {
  const remove = useRemoveMember();

  return (
    <TeamDialog
      title={`Remove ${member.displayName}?`}
      message={readError(remove.error).message}
      submitLabel="Remove"
      destructive
      pending={remove.isPending}
      onSubmit={() => remove.mutate({ id: member.id }, { onSuccess: onClose })}
      onClose={onClose}
    >
      <Text>
        {member.displayName} won't be able to sign in. Their history is kept, and automations they made keep running. You can restore them
        later.
      </Text>
    </TeamDialog>
  );
}
