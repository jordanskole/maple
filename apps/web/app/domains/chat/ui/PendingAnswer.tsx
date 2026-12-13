import { Box, Flex, Spinner, Text, VisuallyHidden } from "@chakra-ui/react";
import type { RoomMember } from "@maple/schema";
import { nameOf } from "../hooks/names";
import type { PendingReply } from "../hooks/pendingReplies";
import MessageByline from "./MessageByline";
import MessageText from "./MessageText";

/** An agent's answer as it streams in, until the saved message takes its place. */
export default function PendingAnswer({ answer, members }: { answer: PendingReply; members: readonly RoomMember[] }) {
  const name = nameOf(members, answer.agentId);

  return (
    <Box as="li">
      <Flex align="center" gap="2" minH={{ base: "9", md: "8" }}>
        <MessageByline name={name} />
        {answer.status === "answering" && (
          <>
            <Spinner size="xs" />
            <VisuallyHidden>{`${name} is answering`}</VisuallyHidden>
            {answer.tool !== undefined && (
              <Text color="fg.muted" fontSize="sm">
                {answer.tool}
              </Text>
            )}
          </>
        )}
      </Flex>
      {answer.text !== "" && <MessageText body={answer.text} />}
      {(answer.status === "failed" || answer.status === "lost") && (
        <Text role="alert" color="fg.error" fontSize="sm">
          {`${name} couldn't answer.`}
        </Text>
      )}
    </Box>
  );
}
