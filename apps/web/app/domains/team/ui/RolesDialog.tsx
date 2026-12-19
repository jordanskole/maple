import type { TeamMember } from "@maple/schema";
import { useAssignRoles } from "@maple/team";
import { useState } from "react";
import FormDialog from "~/lib/FormDialog";
import { readError } from "~/lib/readError";
import RoleCheckboxes from "./RoleCheckboxes";

export default function RolesDialog({ member, onClose }: { member: TeamMember; onClose: () => void }) {
  const assign = useAssignRoles();
  const heldIds = member.roles.map((role) => role.id);
  const [roleIds, setRoleIds] = useState(heldIds);
  const { message, fields } = readError(assign.error, ["roleIds"]);

  return (
    <FormDialog
      title={`Change roles for ${member.displayName}`}
      message={message}
      submitLabel="Save"
      canSubmit={roleIds.length > 0}
      pending={assign.isPending}
      startOnDialog
      onSubmit={() => assign.mutate({ id: member.id, roleIds }, { onSuccess: onClose })}
      onClose={onClose}
    >
      <RoleCheckboxes autoFocus selectedIds={roleIds} heldIds={heldIds} error={fields.roleIds} onChange={setRoleIds} />
    </FormDialog>
  );
}
