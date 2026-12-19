import { Button, Stack, Text } from "@chakra-ui/react";
import { useDisconnectApp } from "@maple/connected-apps";
import type { ConnectedApp } from "@maple/schema";
import ErrorAlert from "~/lib/ErrorAlert";
import { readError } from "~/lib/readError";
import { appsHeading } from "../hooks/appsHeading";
import { describeScope } from "../hooks/describeScope";
import { lastUsed } from "../hooks/lastUsed";

/** An app this person allowed, with what it can do for them now. */
export default function ConnectedAppRow({ app }: { app: ConnectedApp }) {
  const disconnect = useDisconnectApp();
  const { message } = readError(disconnect.error);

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
          size="sm"
          variant="outline"
          flexShrink="0"
          aria-label={`Disconnect ${app.name}`}
          loading={disconnect.isPending}
          onClick={() => disconnect.mutate({ id: app.id }, { onSuccess: () => appsHeading()?.focus() })}
        >
          Disconnect
        </Button>
      </Stack>
      {message && <ErrorAlert message={message} />}
    </Stack>
  );
}
