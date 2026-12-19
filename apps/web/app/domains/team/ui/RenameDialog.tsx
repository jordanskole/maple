import type { TeamMember } from "@maple/schema";
import { useRenameMember } from "@maple/team";
import { useState } from "react";
import { useSession } from "~/domains/identity";
import FormDialog from "~/lib/FormDialog";
import { readError } from "~/lib/readError";
import TextField from "~/lib/TextField";

export default function RenameDialog({ member, onClose }: { member: TeamMember; onClose: () => void }) {
  const { session, refresh } = useSession();
  const rename = useRenameMember();
  const [displayName, setDisplayName] = useState(member.displayName);
  const { message, fields } = readError(rename.error, ["displayName"]);

  function renamed() {
    onClose();
    // The session holds your own name, which the header and chat show.
    if (member.id === session.memberId) void refresh();
  }

  return (
    <FormDialog
      title={`Rename ${member.displayName}`}
      message={message}
      submitLabel="Save"
      pending={rename.isPending}
      onSubmit={() => rename.mutate({ id: member.id, displayName }, { onSuccess: renamed })}
      onClose={onClose}
    >
      <TextField label="Name" required value={displayName} error={fields.displayName} onValueChange={setDisplayName} />
    </FormDialog>
  );
}
