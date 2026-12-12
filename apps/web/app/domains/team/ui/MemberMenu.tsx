import { IconButton, Menu, Portal } from "@chakra-ui/react";
import { IconDots } from "@tabler/icons-react";
import type { DialogAction } from "./MemberDialog";

const LABELS: Record<DialogAction, string> = {
  "set-up-sign-in": "Set up sign-in",
  rename: "Rename",
  "set-username": "Change username",
  "assign-roles": "Change roles",
  "reset-password": "Reset password",
  remove: "Remove",
};

export default function MemberMenu({
  name,
  actions,
  onAction,
}: {
  name: string;
  actions: DialogAction[];
  onAction: (action: DialogAction) => void;
}) {
  return (
    <Menu.Root>
      <Menu.Trigger asChild>
        <IconButton variant="ghost" size="sm" aria-label={`Actions for ${name}`}>
          <IconDots />
        </IconButton>
      </Menu.Trigger>
      <Portal>
        <Menu.Positioner>
          <Menu.Content>
            {actions.map((action) => (
              <Menu.Item
                key={action}
                value={action}
                color={action === "remove" ? "fg.error" : undefined}
                onSelect={() => onAction(action)}
              >
                {LABELS[action]}
              </Menu.Item>
            ))}
          </Menu.Content>
        </Menu.Positioner>
      </Portal>
    </Menu.Root>
  );
}
