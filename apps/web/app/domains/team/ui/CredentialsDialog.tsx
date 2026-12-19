import { Button, Dialog, Portal, Stack, Text } from "@chakra-ui/react";
import type { CredentialsResponse } from "@maple/schema";
import { useState } from "react";
import CopyableValue, { type CopyResult } from "~/lib/CopyableValue";
import { teamHeading } from "../hooks/teamHeading";

/**
 * A new password, shown once. Only Done closes it: a stray click or Escape would lose the password. `onDone` must call
 * the mutation's `reset()`, whose result is the only place the password is kept.
 */
export default function CredentialsDialog({ credentials, onDone }: { credentials: CredentialsResponse; onDone: () => void }) {
  // Only the last copy is reported: the clipboard holds one thing.
  const [last, setLast] = useState<{ field: "username" | "password"; result: CopyResult | null } | null>(null);
  const copying = (field: "username" | "password") => ({
    value: credentials[field],
    result: last?.field === field ? last.result : null,
    onResult: (result: CopyResult | null) => setLast({ field, result }),
  });

  return (
    <Dialog.Root
      open
      closeOnEscape={false}
      closeOnInteractOutside={false}
      finalFocusEl={teamHeading}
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
                <CopyableValue label="Username" {...copying("username")} />
                <CopyableValue label="Password" {...copying("password")} />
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
