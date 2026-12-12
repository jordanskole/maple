import { Text } from "@chakra-ui/react";
import type { TeamMember } from "@maple/schema";
import { useResetPassword } from "@maple/team";
import { mayHaveWorked, readError } from "../hooks/readError";
import CredentialsDialog from "./CredentialsDialog";
import TeamDialog from "./TeamDialog";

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
    <TeamDialog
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
        to an hour.
      </Text>
    </TeamDialog>
  );
}
