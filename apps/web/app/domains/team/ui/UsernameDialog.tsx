import type { TeamMember } from "@maple/schema";
import { useSetUsername } from "@maple/team";
import { useState } from "react";
import FormDialog from "~/lib/FormDialog";
import { readError } from "~/lib/readError";
import UsernameField from "./UsernameField";

export default function UsernameDialog({ member, onClose }: { member: TeamMember; onClose: () => void }) {
  const change = useSetUsername();
  const [username, setUsername] = useState(member.account?.username ?? "");
  const { message, fields } = readError(change.error, ["username"]);

  return (
    <FormDialog
      title={`Change username for ${member.displayName}`}
      message={message}
      submitLabel="Save"
      pending={change.isPending}
      onSubmit={() => change.mutate({ id: member.id, username }, { onSuccess: onClose })}
      onClose={onClose}
    >
      <UsernameField value={username} error={fields.username} onValueChange={setUsername} />
    </FormDialog>
  );
}
