import { Text } from "@chakra-ui/react";
import type { TeamMember } from "@maple/schema";
import { useRemoveMember } from "@maple/team";
import { useRef } from "react";
import { readError } from "../hooks/readError";
import { teamHeading } from "../hooks/teamHeading";
import TeamDialog from "./TeamDialog";

export default function RemoveDialog({ member, onClose }: { member: TeamMember; onClose: () => void }) {
  const remove = useRemoveMember();
  const isRemoved = useRef(false);

  function removed() {
    isRemoved.current = true;
    onClose();
  }

  return (
    <TeamDialog
      title={`Remove ${member.displayName}?`}
      message={readError(remove.error).message}
      submitLabel="Remove"
      destructive
      pending={remove.isPending}
      onSubmit={() => remove.mutate({ id: member.id }, { onSuccess: removed })}
      finalFocusEl={() => (isRemoved.current ? teamHeading() : null)}
      onClose={onClose}
    >
      <Text>
        {member.displayName} won't be able to sign in. Their history is kept, and automations they made keep running. You can restore them
        later.
      </Text>
    </TeamDialog>
  );
}
