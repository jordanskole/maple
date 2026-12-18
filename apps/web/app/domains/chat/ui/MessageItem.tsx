import { Box, Button, Flex, IconButton, Menu, Text } from "@chakra-ui/react";
import { PERMISSIONS, type ChatMessage, type ReactRequest } from "@maple/schema";
import { IconDots, IconMessageReply } from "@tabler/icons-react";
import { memo, useState, type ComponentProps } from "react";
import { useSession } from "~/domains/identity";
import { threadLinkId } from "../hooks/timeline";
import { useAttempt } from "../hooks/useAttempt";
import { useChatStore } from "../hooks/useChat";
import MessageByline from "./MessageByline";
import MessageCard from "./MessageCard";
import MessageMenu from "./MessageMenu";
import MessageText from "./MessageText";
import ReactionBar from "./ReactionBar";
import ReactionPicker from "./ReactionPicker";
import SeenBy from "./SeenBy";
import ThreadLink from "./ThreadLink";

function repliesText(replies: number, newReplies: number): string {
  const count = replies === 1 ? "1 reply" : `${replies} replies`;
  return newReplies > 0 ? `${count}, ${newReplies} new` : count;
}

// With a mouse, only on the message under it, or with the focus inside.
const ON_HOVER = {
  "@media (hover: hover)": {
    opacity: 0,
    "li:hover > * > &, li:focus-within > * > &, &:has([data-state=open])": { opacity: 1 },
  },
};

/**
 * One stored message. `replies` is left out inside a thread, where a message opens none and says nothing of who saw it.
 */
function MessageItem({
  message,
  author,
  isAutomation = false,
  myId,
  today,
  replies,
  newReplies = 0,
  isLatest = false,
}: {
  message: ChatMessage;
  /** The author's name. */
  author: string;
  /** Whether the author is an automation, which posts cards. */
  isAutomation?: boolean;
  /** Missing when I'm not in the room. */
  myId: string | undefined;
  /** From `useToday`. A prop, because nothing else renders an old message again at midnight. */
  today: string;
  replies?: number;
  newReplies?: number;
  /** The latest message in the room, which always says who has seen it. */
  isLatest?: boolean;
}) {
  const store = useChatStore();
  const { can } = useSession();
  const { busy, error, attempt } = useAttempt();
  const [showsSeenBy, setShowsSeenBy] = useState(false);

  const { id, roomId } = message;
  const inRoom = replies !== undefined;
  const isMine = message.authorId === myId;
  const canWrite = myId !== undefined && can(PERMISSIONS.CREATE_MESSAGE_SELF);
  const react = (emoji: ReactRequest["emoji"]) => {
    const isOn = message.reactions.some((each) => each.emoji === emoji && each.principalIds.includes(myId ?? ""));
    void attempt(() => store.react(roomId, id, emoji, !isOn));
  };
  const toThread = { roomId, threadId: id, id: threadLinkId(id) };

  return (
    <Box as="li">
      <Flex align="center" gap="2" minH={{ base: "9", md: "8" }}>
        <MessageByline name={author} sentAt={message.sentAt} today={today} isAutomation={isAutomation} />
        <Flex ms="auto" color="fg.muted" css={ON_HOVER}>
          {canWrite && <ReactionPicker onPick={react} />}
          {canWrite && replies === 0 && (
            <IconButton asChild variant="ghost" size={{ base: "sm", md: "xs" }} color="inherit">
              <ThreadLink {...toThread} aria-label="Reply in a thread">
                <IconMessageReply />
              </ThreadLink>
            </IconButton>
          )}
          {inRoom && isMine && !isLatest && (
            <MessageMenu label="More" icon={<IconDots />} values={["seen-by"]}>
              <Menu.Item value="seen-by" onSelect={() => setShowsSeenBy((shows) => !shows)}>
                {showsSeenBy ? "Hide seen by" : "Seen by"}
              </Menu.Item>
            </MessageMenu>
          )}
        </Flex>
      </Flex>
      {/* A card takes the place of the body here. The body, which is Markdown too, is what is announced and what agents read. */}
      {message.card ? <MessageCard card={message.card} /> : <MessageText body={message.body} />}
      {message.cutOff && (
        <Text color="fg.muted" fontSize="xs">
          Reply was cut off.
        </Text>
      )}
      <ReactionBar reactions={message.reactions} myId={myId} busy={busy} error={error} onToggle={canWrite ? react : undefined} />
      {replies !== undefined && replies > 0 && (
        <Button asChild variant="ghost" size={{ base: "sm", md: "xs" }} mt="1" ms="-2" px="2" colorPalette="blue" color="colorPalette.fg">
          <ThreadLink {...toThread}>{repliesText(replies, newReplies)}</ThreadLink>
        </Button>
      )}
      {inRoom && (isLatest || showsSeenBy) && <SeenBy message={message} myId={myId} saysNobody={!isLatest} />}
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
