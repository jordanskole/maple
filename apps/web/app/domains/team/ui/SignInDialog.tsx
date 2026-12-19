import type { TeamMember } from "@maple/schema";
import { useSetUpSignIn } from "@maple/team";
import { useState } from "react";
import FormDialog from "~/lib/FormDialog";
import { mayHaveWorked, readError } from "~/lib/readError";
import CredentialsDialog from "./CredentialsDialog";
import EmailField from "./EmailField";
import UsernameField from "./UsernameField";

export default function SignInDialog({ member, onClose }: { member: TeamMember; onClose: () => void }) {
  const setUp = useSetUpSignIn();
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const { message, fields } = readError(setUp.error, ["username", "email"]);

  if (setUp.data) {
    return (
      <CredentialsDialog
        credentials={setUp.data}
        onDone={() => {
          setUp.reset();
          onClose();
        }}
      />
    );
  }

  return (
    <FormDialog
      title={`Set up sign-in for ${member.displayName}`}
      message={message}
      messageDetail={mayHaveWorked(setUp.error) ? "It may have worked. If the list shows a username, use Reset password." : undefined}
      submitLabel="Set up sign-in"
      pending={setUp.isPending}
      onSubmit={() => setUp.mutate({ id: member.id, username, ...(email.trim() ? { email: email.trim() } : {}) })}
      onClose={onClose}
    >
      <UsernameField value={username} error={fields.username} onValueChange={setUsername} />
      <EmailField value={email} error={fields.email} onValueChange={setEmail} />
    </FormDialog>
  );
}
