import { Button, Stack, Text } from "@chakra-ui/react";
import { useDisconnectApp } from "@maple/connected-apps";
import type { ConnectedApp } from "@maple/schema";
import { useEffect, useRef } from "react";
import ErrorAlert from "~/lib/ErrorAlert";
import { mayHaveWorked, readError } from "~/lib/readError";
import { appsHeading } from "../hooks/appsHeading";
import { describeScope } from "../hooks/describeScope";
import { lastUsed } from "../hooks/lastUsed";

/** An app this person allowed, with what it can do for them now. */
export default function ConnectedAppRow({ app }: { app: ConnectedApp }) {
  const disconnect = useDisconnectApp();
  const { message } = readError(disconnect.error);

  // While the request runs the button is disabled, and a browser soon moves the focus off a disabled button, to the body.
  // After a failure it goes back to the button, next to the error, unless the person has put it somewhere else.
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (disconnect.isError && document.activeElement === document.body) button.current?.focus();
  }, [disconnect.isError]);

  // A disconnect can take effect and still fail. Then the refreshed list drops this row, and the button goes with it.
  const mayBeGone = useRef(false);
  useEffect(
    () => () => {
      // Runs once the row is off the page. The body has the focus when nothing does, so nobody is moved from elsewhere.
      if (mayBeGone.current && document.activeElement === document.body) appsHeading()?.focus();
    },
    [],
  );

  function submit() {
    disconnect.mutate(
      { id: app.id },
      {
        onSuccess: () => appsHeading()?.focus(),
        onError: (error) => {
          mayBeGone.current = mayHaveWorked(error);
        },
      },
    );
  }

  return (
    <Stack as="li" direction="column" gap="2" py="3" borderBottomWidth="1px">
      <Stack direction="row" justify="space-between" align="center" gap="3">
        <Stack direction="column" gap="1" minW="0" overflowWrap="anywhere">
          <Text fontWeight="medium">{app.name}</Text>
          {app.scopes.map((scope) => (
            <Text key={scope} fontSize="sm">
              {describeScope(scope)}
            </Text>
          ))}
          {app.scopes.length === 0 && (
            <Text fontSize="sm">It can't do anything for you now, because you don't have the permissions it asks for.</Text>
          )}
          <Text fontSize="sm" color="fg.muted">
            {lastUsed(app.lastUsedAt)}
          </Text>
        </Stack>
        <Button
          ref={button}
          size="sm"
          variant="outline"
          flexShrink="0"
          aria-label={`Disconnect ${app.name}`}
          loading={disconnect.isPending}
          onClick={submit}
        >
          Disconnect
        </Button>
      </Stack>
      {message && <ErrorAlert message={message} />}
    </Stack>
  );
}
