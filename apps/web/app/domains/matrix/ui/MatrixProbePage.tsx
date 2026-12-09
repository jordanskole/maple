import { Heading, Stack, Text } from "@chakra-ui/react";
import ProbeRoom from "./ProbeRoom";

/** Dev-only page that proves the browser can chat through our homeserver. */
export default function MatrixProbePage() {
  const homeserverUrl = import.meta.env.VITE_MATRIX_HOMESERVER_URL as string | undefined;
  return (
    <Stack gap="4" p="6" maxW="3xl" mx="auto" h="100vh">
      <Heading size="md">Matrix probe (dev only)</Heading>
      {homeserverUrl ? (
        <ProbeRoom homeserverUrl={homeserverUrl} />
      ) : (
        <Text>
          Set VITE_MATRIX_HOMESERVER_URL in apps/web/.env.local to the homeserver's address, then restart the dev
          server.
        </Text>
      )}
    </Stack>
  );
}
