import { Button, Menu, Portal } from "@chakra-ui/react";
import { IconChevronDown } from "@tabler/icons-react";
import { useSession } from "../hooks/useSession";

export default function SignedInAs() {
  const { member, members, switchTo, signOut } = useSession();
  const others = members.filter((choice) => choice.memberId !== member.memberId);

  return (
    <Menu.Root>
      <Menu.Trigger asChild>
        <Button variant="ghost" size="sm">
          {member.displayName}
          <IconChevronDown />
        </Button>
      </Menu.Trigger>
      <Portal>
        <Menu.Positioner>
          <Menu.Content>
            {others.length > 0 && (
              <>
                <Menu.ItemGroup>
                  <Menu.ItemGroupLabel>Switch to</Menu.ItemGroupLabel>
                  {others.map((choice) => (
                    <Menu.Item key={choice.memberId} value={choice.memberId} onSelect={() => switchTo(choice.memberId)}>
                      {choice.displayName}
                    </Menu.Item>
                  ))}
                </Menu.ItemGroup>
                <Menu.Separator />
              </>
            )}
            <Menu.Item value="sign-out" onSelect={() => signOut()}>
              Sign out
            </Menu.Item>
          </Menu.Content>
        </Menu.Positioner>
      </Portal>
    </Menu.Root>
  );
}
