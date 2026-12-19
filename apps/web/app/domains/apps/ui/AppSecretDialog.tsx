import { Button, Dialog, Portal, Stack, Text } from "@chakra-ui/react";
import type { RegisterAppResponse } from "@maple/schema";
import { useState } from "react";
import CopyableValue, { type CopyResult } from "~/lib/CopyableValue";
import { connectUrl, tokenUrl } from "../hooks/addresses";
import { appsHeading } from "../hooks/appsHeading";

/**
 * What a new app needs, with its secret, shown once. Only Done closes it: a stray click or Escape would lose the secret.
 * `onDone` must call the mutation's `reset()`, whose result is the only place the secret is kept.
 */
export default function AppSecretDialog({
  registration: { app, clientSecret },
  cognitoDomain,
  onDone,
}: {
  registration: RegisterAppResponse;
  cognitoDomain: string | null;
  onDone: () => void;
}) {
  // Only the last copy is reported: the clipboard holds one thing.
  const [last, setLast] = useState<{ label: string; result: CopyResult | null } | null>(null);
  const copying = (label: string) => ({
    label,
    result: last?.label === label ? last.result : null,
    onResult: (result: CopyResult | null) => setLast({ label, result }),
  });

  return (
    <Dialog.Root open closeOnEscape={false} closeOnInteractOutside={false} finalFocusEl={appsHeading}>
      <Portal>
        <Dialog.Backdrop />
        <Dialog.Positioner px="4">
          <Dialog.Content>
            <Dialog.Header>
              <Dialog.Title overflowWrap="anywhere">{app.name} is registered</Dialog.Title>
            </Dialog.Header>
            <Dialog.Body>
              <Stack direction="column" gap="4">
                <Text>
                  Copy the client secret into the app now. It can't be shown again: if it's lost, remove the app and register it again.
                </Text>
                <CopyableValue {...copying("Client ID")} value={app.clientId} />
                <CopyableValue {...copying("Client secret")} value={clientSecret} />
                <CopyableValue {...copying("Authorize URL")} value={connectUrl(window.location.origin)} />
                {cognitoDomain === null ? (
                  <Text>There is no sign-in server here, so there is no token URL and the app can't get a token.</Text>
                ) : (
                  <CopyableValue {...copying("Token URL")} value={tokenUrl(cognitoDomain)} />
                )}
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
