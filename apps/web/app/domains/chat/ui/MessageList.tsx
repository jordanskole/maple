import { Spinner, Stack, Text } from "@chakra-ui/react";
import type { Message } from "@maple/schema";
import { useSession } from "~/domains/identity";
import { useAgents } from "../api/agents";
import type { PendingReply } from "../hooks/pendingReplies";

const timeFormat = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });

export default function MessageList({
  messages,
  pending,
  cutOffIds,
}: {
  messages: Message[];
  pending: PendingReply[];
  cutOffIds: ReadonlySet<string>;
}) {
  const { members } = useSession();
  const agents = useAgents();

  function nameOf(authorId: string): string {
    return (
      members.find((member) => member.memberId === authorId)?.displayName ??
      agents.find((agent) => agent.id === authorId)?.displayName ??
      "Someone"
    );
  }

  if (messages.length === 0 && pending.length === 0) {
    return (
      <Text color="fg.muted" textAlign="center" py="10">
        No messages yet. Say hello.
      </Text>
    );
  }

  return (
    <Stack direction="column" gap="4">
      {messages.map((message) => (
        <Stack key={message.id} direction="column" gap="1">
          <Stack direction="row" gap="2" align="baseline">
            <Text fontWeight="semibold" fontSize="sm">
              {nameOf(message.authorId)}
            </Text>
            <Text color="fg.muted" fontSize="xs">
              {timeFormat.format(new Date(message.sentAt))}
            </Text>
          </Stack>
          <Text whiteSpace="pre-wrap">{message.body}</Text>
          {cutOffIds.has(message.id) && (
            <Text color="fg.muted" fontSize="xs">
              Reply was cut off.
            </Text>
          )}
        </Stack>
      ))}
      {pending.map((reply) => {
        if (reply.notice !== undefined) {
          return (
            <Text key={reply.runId} color="fg.error">
              {reply.notice}
            </Text>
          );
        }
        const name = nameOf(reply.agentId);
        return (
          <Stack key={reply.runId} direction="column" gap="1">
            <Text fontWeight="semibold" fontSize="sm">
              {name}
            </Text>
            {reply.text !== "" && <Text whiteSpace="pre-wrap">{reply.text}</Text>}
            {reply.failed ? (
              <Text color="fg.error">{`${name} couldn't answer.`}</Text>
            ) : (
              <Stack direction="row" gap="2" align="center">
                <Spinner size="xs" />
                {reply.tool !== undefined && (
                  <Text color="fg.muted" fontSize="sm">
                    {reply.tool}
                  </Text>
                )}
              </Stack>
            )}
          </Stack>
        );
      })}
    </Stack>
  );
}
