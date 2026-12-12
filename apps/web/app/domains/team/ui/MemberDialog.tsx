import type { ManageAction, TeamMember } from "@maple/schema";
import RemoveDialog from "./RemoveDialog";
import RenameDialog from "./RenameDialog";
import ResetPasswordDialog from "./ResetPasswordDialog";
import RolesDialog from "./RolesDialog";
import SignInDialog from "./SignInDialog";
import UsernameDialog from "./UsernameDialog";

/** The actions that open a dialog: all but Restore, which needs no questions. */
export type DialogAction = Exclude<ManageAction, "restore">;

const DIALOGS: Record<DialogAction, React.ComponentType<{ member: TeamMember; onClose: () => void }>> = {
  "set-up-sign-in": SignInDialog,
  rename: RenameDialog,
  "set-username": UsernameDialog,
  "assign-roles": RolesDialog,
  "reset-password": ResetPasswordDialog,
  remove: RemoveDialog,
};

/** The dialog for one action on one person. `member` is who they were when it opened. */
export default function MemberDialog({ action, member, onClose }: { action: DialogAction; member: TeamMember; onClose: () => void }) {
  const ActionDialog = DIALOGS[action];
  return <ActionDialog member={member} onClose={onClose} />;
}
