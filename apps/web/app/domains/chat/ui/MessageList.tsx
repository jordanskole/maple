import { Stack, Text } from "@chakra-ui/react";
import type { Message } from "@maple/schema";
import { useSession } from "~/domains/identity";

const timeFormat = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });

export default function MessageList({ messages }: { messages: Message[] }) {
  const { members } = useSession();

  if (messages.length === 0) {
    return (
      <Text color="fg.muted" textAlign="center" py="10">
        No messages yet. Say hello.
      </Text>
    );
  }

  return (
    <Stack direction="column" gap="4">
      {messages.map((message) => {
        const author = members.find((member) => member.memberId === message.authorMemberId);
        return (
          <Stack key={message.id} direction="column" gap="1">
            <Stack direction="row" gap="2" align="baseline">
              <Text fontWeight="semibold" fontSize="sm">
                {author?.displayName ?? "Someone"}
              </Text>
              <Text color="fg.muted" fontSize="xs">
                {timeFormat.format(new Date(message.sentAt))}
              </Text>
            </Stack>
            <Text whiteSpace="pre-wrap">{message.body}</Text>
          </Stack>
        );
      })}
    </Stack>
  );
}
