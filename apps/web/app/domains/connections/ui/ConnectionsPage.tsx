import { Alert, Button, Heading, Spinner, Stack, Text } from "@chakra-ui/react";
import { PERMISSIONS, type Mailbox } from "@maple/schema";
import { useState } from "react";
import { useSession } from "~/domains/identity";
import ErrorAlert from "~/lib/ErrorAlert";
import { readError } from "~/lib/readError";
import { useMailboxes, useStartGmail } from "../api/mailboxes";
import DisconnectMailboxDialog from "./DisconnectMailboxDialog";

const connectedOn = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" });

/** Only Google's own sign-in page is somewhere to send the browser: the API's answer is checked, not trusted. */
function isGoogleSignIn(address: string): boolean {
  try {
    const url = new URL(address);
    return url.protocol === "https:" && url.hostname === "accounts.google.com";
  } catch {
    return false;
  }
}

/**
 * The person's mail accounts. `failedNotice` is set when they came back from Google without connecting anything.
 * Connect and Reconnect need `read:mail@self`; anyone may disconnect what they have.
 */
export default function ConnectionsPage({ failedNotice = false }: { failedNotice?: boolean }) {
  const { can } = useSession();
  const { mailboxes, gmailAvailable, isPending, isFailed, refetch } = useMailboxes();
  const mayConnect = can(PERMISSIONS.READ_MAIL_SELF);
  const canConnect = mayConnect && gmailAvailable;
  const notSetUp = mayConnect && !gmailAvailable;
  const start = useStartGmail();
  const [disconnecting, setDisconnecting] = useState<Mailbox | null>(null);
  const [badAddress, setBadAddress] = useState(false);
  const startMessage = badAddress ? "Gmail couldn't be connected. Try again." : start.isError ? readError(start.error).message : null;
  const shown = mailboxes.filter((mailbox) => mailbox.status !== "disconnected");

  function connect() {
    setBadAddress(false);
    start.mutate(window.location.origin, {
      onSuccess: ({ url }) => {
        if (isGoogleSignIn(url)) window.location.assign(url);
        else setBadAddress(true);
      },
    });
  }

  return (
    <Stack direction="column" gap="6" p={{ base: "4", md: "6" }} maxW="4xl" mx="auto">
      <Heading as="h1" size="lg">
        Connections
      </Heading>
      {failedNotice && (
        <Alert.Root status="warning" role="status">
          <Alert.Indicator />
          <Alert.Title>Gmail wasn't connected.</Alert.Title>
        </Alert.Root>
      )}

      <Stack as="section" aria-labelledby="gmail-heading" direction="column" gap="3">
        <Stack direction="row" wrap="wrap" justify="space-between" align="center" gap="3">
          <Heading as="h2" size="md" id="gmail-heading">
            Gmail
          </Heading>
          {canConnect && (
            <Button loading={start.isPending} onClick={connect}>
              Connect Gmail
            </Button>
          )}
        </Stack>
        {startMessage && <ErrorAlert message={startMessage} />}
        {isPending && <Spinner aria-label="Loading connections" />}
        {isFailed && (
          <ErrorAlert message="Maple couldn't load your connections.">
            <Button size="xs" variant="outline" onClick={refetch}>
              Retry
            </Button>
          </ErrorAlert>
        )}
        {!isPending && !isFailed && notSetUp && <Text color="fg.muted">Gmail isn't set up for this household yet.</Text>}
        {!isPending && !isFailed && !notSetUp && shown.length === 0 && <Text color="fg.muted">No Gmail account is connected.</Text>}
        {shown.length > 0 && (
          <Stack as="ul" listStyleType="none" direction="column" gap="0" borderTopWidth="1px">
            {shown.map((mailbox) => (
              <Stack as="li" key={mailbox.id} direction="row" wrap="wrap" justify="space-between" align="center" gap="3" py="3" borderBottomWidth="1px">
                <Stack direction="column" gap="0" minW="0" overflowWrap="anywhere">
                  <Text fontWeight="medium">{mailbox.address}</Text>
                  <Text fontSize="sm" color="fg.muted">
                    {mailbox.status === "needsReconnect" ? "Needs reconnecting" : `Connected ${connectedOn(mailbox.connectedAt)}`}
                  </Text>
                </Stack>
                <Stack direction="row" gap="2">
                  {mailbox.status === "needsReconnect" && canConnect && (
                    <Button size="sm" variant="outline" aria-label={`Reconnect ${mailbox.address}`} loading={start.isPending} onClick={connect}>
                      Reconnect
                    </Button>
                  )}
                  <Button size="sm" variant="outline" aria-label={`Disconnect ${mailbox.address}`} onClick={() => setDisconnecting(mailbox)}>
                    Disconnect
                  </Button>
                </Stack>
              </Stack>
            ))}
          </Stack>
        )}
      </Stack>

      <Text color="fg.muted">Only you can use these. Maple can read this mail but can't send, change or delete it.</Text>
      {disconnecting && <DisconnectMailboxDialog mailbox={disconnecting} onClose={() => setDisconnecting(null)} />}
    </Stack>
  );
}
