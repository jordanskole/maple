import { Text } from "@chakra-ui/react";
import type { TeamMember } from "@maple/schema";
import { useResetPassword } from "@maple/team";
import FormDialog from "~/lib/FormDialog";
import { mayHaveWorked, readError } from "~/lib/readError";
import CredentialsDialog from "./CredentialsDialog";

export default function ResetPasswordDialog({ member, onClose }: { member: TeamMember; onClose: () => void }) {
  const resetPassword = useResetPassword();

  if (resetPassword.data) {
    return (
      <CredentialsDialog
        credentials={resetPassword.data}
        onDone={() => {
          resetPassword.reset();
          onClose();
        }}
      />
    );
  }

  return (
    <FormDialog
      title={`Reset password for ${member.displayName}?`}
      message={readError(resetPassword.error).message}
      messageDetail={
        mayHaveWorked(resetPassword.error) ? "The password may have changed. Reset it again to get one that works." : undefined
      }
      submitLabel="Reset password"
      destructive
      pending={resetPassword.isPending}
      onSubmit={() => resetPassword.mutate({ id: member.id })}
      onClose={onClose}
    >
      <Text>
        {member.displayName} will need the new password next time they sign in. A device that's already signed in can keep working for up
        to an hour. Their connected apps will be disconnected.
      </Text>
    </FormDialog>
  );
}
