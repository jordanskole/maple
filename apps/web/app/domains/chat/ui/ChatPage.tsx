import { Box, Heading, Stack } from "@chakra-ui/react";
import { useConversation } from "../hooks/useConversation";
import Composer from "./Composer";
import MessageList from "./MessageList";

export default function ChatPage() {
  const { messages, pending, cutOffIds, send } = useConversation();

  return (
    <Stack direction="column" h="full" gap="0" maxW="3xl" mx="auto">
      <Heading size="md" px="4" py="3">
        Family chat
      </Heading>
      <Box flex="1" minH="0" overflow="auto" px="4">
        <MessageList messages={messages} pending={pending} cutOffIds={cutOffIds} />
      </Box>
      <Box p="4" borderTopWidth="1px">
        <Composer onSend={send} />
      </Box>
    </Stack>
  );
}
