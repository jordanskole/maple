import { Text } from "@chakra-ui/react";
import { ADDED_WITHOUT_SIGN_IN } from "@maple/schema";
import { useAddMember } from "@maple/team";
import { useState } from "react";
import FormDialog from "~/lib/FormDialog";
import { mayHaveWorked, readError } from "~/lib/readError";
import TextField from "~/lib/TextField";
import CredentialsDialog from "./CredentialsDialog";
import EmailField from "./EmailField";
import RoleCheckboxes from "./RoleCheckboxes";
import UsernameField from "./UsernameField";

export default function AddPersonDialog({ onClose }: { onClose: () => void }) {
  const add = useAddMember();
  const [displayName, setDisplayName] = useState("");
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [roleIds, setRoleIds] = useState<string[]>([]);
  const { message, fields } = readError(add.error, ["displayName", "username", "email", "roleIds"]);

  if (add.data) {
    return (
      <CredentialsDialog
        credentials={add.data}
        onDone={() => {
          add.reset();
          onClose();
        }}
      />
    );
  }

  // The person exists, so there is no form to send again: the list shows them with Set up sign-in.
  if (message?.startsWith(ADDED_WITHOUT_SIGN_IN)) {
    return (
      <FormDialog title="Sign-in isn't set up" message={message} onClose={onClose}>
        <Text>Don't add them again. Use Set up sign-in beside their name in the list.</Text>
      </FormDialog>
    );
  }

  // The person may exist, so there is no form here either.
  if (mayHaveWorked(add.error)) {
    return (
      <FormDialog
        title="Add person"
        message={message}
        messageDetail="They may have been added. Close this and check the list. If they have a username, use Reset password; if not, use Set up sign-in."
        onClose={onClose}
      />
    );
  }

  return (
    <FormDialog
      title="Add person"
      message={message}
      submitLabel="Add"
      canSubmit={roleIds.length > 0}
      pending={add.isPending}
      onSubmit={() => add.mutate({ displayName, username, ...(email.trim() ? { email: email.trim() } : {}), roleIds })}
      onClose={onClose}
    >
      <TextField label="Name" required value={displayName} error={fields.displayName} onValueChange={setDisplayName} />
      <UsernameField value={username} error={fields.username} onValueChange={setUsername} />
      <EmailField value={email} error={fields.email} onValueChange={setEmail} />
      <RoleCheckboxes selectedIds={roleIds} error={fields.roleIds} onChange={setRoleIds} />
    </FormDialog>
  );
}
