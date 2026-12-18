import { Button, Menu } from "@chakra-ui/react";
import type { InsertGroup, InsertOption } from "@maple/automations";
import { IconPlus } from "@tabler/icons-react";
import { useState } from "react";

/** The menu of earlier steps' results beside a text field. `into` names the field, for someone who can't see which it is beside. */
export default function InsertResultMenu({
  into,
  groupsNow,
  onInsert,
}: {
  into: string;
  /** What can be inserted where the cursor is. Asked each time the menu opens. */
  groupsNow: () => InsertGroup[];
  onInsert: (option: InsertOption) => void;
}) {
  const [groups, setGroups] = useState<InsertGroup[]>([]);

  return (
    <Menu.Root lazyMount unmountOnExit positioning={{ placement: "bottom-end" }} onOpenChange={({ open }) => open && setGroups(groupsNow())}>
      <Menu.Trigger asChild>
        <Button variant="ghost" size={{ base: "sm", md: "xs" }} minH={{ base: "11", md: "8" }} aria-label={`Insert a result into ${into}`}>
          <IconPlus aria-hidden />
          Insert a result
        </Button>
      </Menu.Trigger>
      {/* Not in a Portal: the settings are in a dialog, and what is outside it can't be reached. */}
      <Menu.Positioner>
        <Menu.Content maxH="min(20rem, var(--available-height))" maxW="calc(100vw - 2rem)" overflowY="auto">
          {groups.map(({ label, options }) => (
            <Menu.ItemGroup key={label}>
              <Menu.ItemGroupLabel>{label}</Menu.ItemGroupLabel>
              {options.map((option) => (
                <Menu.Item key={option.before} value={option.before} minH={{ base: "11", md: "8" }} onSelect={() => onInsert(option)}>
                  {option.label}
                </Menu.Item>
              ))}
            </Menu.ItemGroup>
          ))}
        </Menu.Content>
      </Menu.Positioner>
    </Menu.Root>
  );
}
