import { Button, Stack, Text } from "@chakra-ui/react";
import { useAttempt } from "../hooks/useAttempt";
import { useChatStore } from "../hooks/useChat";

/** In place of the composer, in a public room I can read but haven't joined. */
export default function JoinRoom({ roomId, name }: { roomId: string; name: string }) {
  const store = useChatStore();
  const { busy, error, attempt } = useAttempt();

  return (
    <Stack direction="row" wrap="wrap" align="center" justify="space-between" gap="3" p="4" borderTopWidth="1px">
      <Text color="fg.muted">Join {name} to write here.</Text>
      <Button loading={busy} loadingText="Join" onClick={() => void attempt(() => store.join(roomId))}>
        Join
      </Button>
      {error !== null && (
        <Text role="alert" color="fg.error" fontSize="sm" w="full">
          {error}
        </Text>
      )}
    </Stack>
  );
}
