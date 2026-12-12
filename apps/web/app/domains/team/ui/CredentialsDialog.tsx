import { Button, Dialog, Portal, Stack, Text } from "@chakra-ui/react";
import type { CredentialsResponse } from "@maple/schema";
import { TEAM_HEADING_ID } from "../hooks/teamHeading";
import CopyableValue from "./CopyableValue";

/**
 * A new password, shown once. Only Done closes it: a stray click or Escape would lose the password. `onDone` must call
 * the mutation's `reset()`, whose result is the only place the password is kept.
 */
export default function CredentialsDialog({ credentials, onDone }: { credentials: CredentialsResponse; onDone: () => void }) {
  return (
    <Dialog.Root
      open
      closeOnEscape={false}
      closeOnInteractOutside={false}
      finalFocusEl={() => document.getElementById(TEAM_HEADING_ID)}
    >
      <Portal>
        <Dialog.Backdrop />
        <Dialog.Positioner px="4">
          <Dialog.Content>
            <Dialog.Header>
              <Dialog.Title>Sign-in for {credentials.member.displayName}</Dialog.Title>
            </Dialog.Header>
            <Dialog.Body>
              <Stack direction="column" gap="4">
                <Text>Write this down or copy it now. It won't be shown again.</Text>
                <CopyableValue label="Username" value={credentials.username} />
                <CopyableValue label="Password" value={credentials.password} />
              </Stack>
            </Dialog.Body>
            <Dialog.Footer>
              <Button onClick={onDone}>Done</Button>
            </Dialog.Footer>
          </Dialog.Content>
        </Dialog.Positioner>
      </Portal>
    </Dialog.Root>
  );
}
