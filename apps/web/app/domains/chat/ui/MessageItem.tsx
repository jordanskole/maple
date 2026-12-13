import { Box, Flex, Menu, Text } from "@chakra-ui/react";
import type { ChatMessage } from "@maple/schema";
import { IconDots } from "@tabler/icons-react";
import { memo, useState, type ComponentProps } from "react";
import MessageByline from "./MessageByline";
import MessageMenu from "./MessageMenu";
import MessageText from "./MessageText";
import SeenBy from "./SeenBy";

// With a mouse, only on the message under it, or with the focus inside.
const ON_HOVER = {
  "@media (hover: hover)": {
    opacity: 0,
    "li:hover > * > &, li:focus-within > * > &, &:has([data-state=open])": { opacity: 1 },
  },
};

/** One stored message. */
function MessageItem({
  message,
  author,
  myId,
  today,
  isLatest = false,
}: {
  message: ChatMessage;
  /** The author's name. */
  author: string;
  /** Missing when I'm not in the room. */
  myId: string | undefined;
  /** From `useToday`. A prop, because nothing else renders an old message again at midnight. */
  today: string;
  /** The latest message in the room, which always says who has seen it. */
  isLatest?: boolean;
}) {
  const [showsSeenBy, setShowsSeenBy] = useState(false);
  const isMine = message.authorId === myId;

  return (
    <Box as="li">
      <Flex align="center" gap="2" minH={{ base: "9", md: "8" }}>
        <MessageByline name={author} sentAt={message.sentAt} today={today} />
        <Flex ms="auto" color="fg.muted" css={ON_HOVER}>
          {isMine && !isLatest && (
            <MessageMenu label="More" icon={<IconDots />} values={["seen-by"]}>
              <Menu.Item value="seen-by" onSelect={() => setShowsSeenBy((shows) => !shows)}>
                {showsSeenBy ? "Hide seen by" : "Seen by"}
              </Menu.Item>
            </MessageMenu>
          )}
        </Flex>
      </Flex>
      <MessageText body={message.body} />
      {message.cutOff && (
        <Text color="fg.muted" fontSize="xs">
          Reply was cut off.
        </Text>
      )}
      {(isLatest || showsSeenBy) && <SeenBy message={message} myId={myId} saysNobody={!isLatest} />}
    </Box>
  );
}

type Props = ComponentProps<typeof MessageItem>;

/** Every fold makes new messages, though nearly all say what they did. */
function isSame({ message: before, ...was }: Props, { message: after, ...is }: Props): boolean {
  const keys = Object.keys({ ...was, ...is }) as (keyof typeof was)[];
  return keys.every((key) => was[key] === is[key]) && (before === after || JSON.stringify(before) === JSON.stringify(after));
}

export default memo(MessageItem, isSame);
