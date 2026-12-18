import { Box, Button } from "@chakra-ui/react";
import { unescapeMarkdown, type ChatMessage, type RoomMember } from "@maple/schema";
import { nameOf } from "../hooks/names";
import { threadLinkId } from "../hooks/timeline";
import ThreadLink from "./ThreadLink";

/** Where a reply falls in the room when its thread began before what is loaded. Opens the thread. */
export default function OldThreadRow({
  reply,
  first,
  threadId,
  members,
}: {
  reply: ChatMessage;
  first: ChatMessage | undefined;
  threadId: string;
  members: readonly RoomMember[];
}) {
  const about = first ? unescapeMarkdown(first.body.split(/\r\n|\r|\n/, 1)[0]!) : "an older message";

  return (
    <Box as="li">
      <Button asChild variant="subtle" size={{ base: "sm", md: "xs" }} maxW="full" justifyContent="flex-start" fontWeight="normal">
        <ThreadLink id={threadLinkId(reply.id)} roomId={reply.roomId} threadId={threadId}>
          <Box as="span" truncate>{`${nameOf(members, reply.authorId)} replied to: ${about}`}</Box>
        </ThreadLink>
      </Button>
    </Box>
  );
}
