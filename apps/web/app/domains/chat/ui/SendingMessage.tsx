import { Box, Button, Flex, Stack, Text } from "@chakra-ui/react";
import { useSession } from "~/domains/identity";
import { useChatStore } from "../hooks/useChat";
import type { SendingMessage as Message } from "../store/chatStore";
import MessageByline from "./MessageByline";
import MessageText from "./MessageText";

/** A message of mine that isn't stored yet. */
export default function SendingMessage({ message }: { message: Message }) {
  const store = useChatStore();
  const { member } = useSession();

  return (
    <Box as="li">
      <Flex align="center" gap="2" minH={{ base: "9", md: "8" }}>
        <MessageByline name={member.displayName} />
        {!message.failed && (
          <Text color="fg.muted" fontSize="xs">
            Sending
          </Text>
        )}
      </Flex>
      <Box opacity={message.failed ? undefined : 0.7}>
        <MessageText body={message.body} />
      </Box>
      {message.failed && (
        <Stack direction="row" align="center" gap="2" mt="1">
          <Text role="alert" color="fg.error" fontSize="sm">
            Not sent.
          </Text>
          <Button size={{ base: "sm", md: "xs" }} variant="outline" onClick={() => void store.retry(message.clientId)}>
            Retry
          </Button>
          <Button size={{ base: "sm", md: "xs" }} variant="ghost" onClick={() => store.discard(message.clientId)}>
            Discard
          </Button>
        </Stack>
      )}
    </Box>
  );
}
