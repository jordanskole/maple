import { Box, Button, Center, Flex, Heading, Spinner, Stack, Text, VisuallyHidden } from "@chakra-ui/react";
import { EventIdSchema, timeOfEventId, type RoomMember } from "@maple/schema";
import { IconArrowLeft, IconX } from "@tabler/icons-react";
import { useEffect, useEffectEvent, useMemo, useRef } from "react";
import ErrorAlert from "~/lib/ErrorAlert";
import { isAutomation, nameOf } from "../hooks/names";
import { useAnswers } from "../hooks/useAnswers";
import { useAttempt } from "../hooks/useAttempt";
import { useChat, useChatStore } from "../hooks/useChat";
import { useShownItems } from "../hooks/useShownItems";
import { useStickyScroll } from "../hooks/useStickyScroll";
import type { RoomView } from "../store/chatStore";
import BackLink from "./BackLink";
import MessageItem from "./MessageItem";
import PendingAnswer from "./PendingAnswer";
import SendingMessage from "./SendingMessage";

const CLOCKS_DIFFER_MS = 60_000;

/** A message and its replies. `covers` the room on a narrow screen. `children` is where to write. */
export default function ThreadPanel({
  room,
  me,
  threadId,
  covers,
  today,
  children,
}: {
  room: RoomView;
  me: RoomMember | undefined;
  threadId: string;
  covers: boolean;
  today: string;
  children: React.ReactNode;
}) {
  const store = useChatStore();
  const { sending: allSending, caughtUp, offline } = useChat();
  const sending = allSending.filter(({ roomId, parentId }) => roomId === room.id && parentId === threadId);
  const answers = useAnswers(room.id, threadId);
  // Its first message, then the replies: ids sort by time, so it is never after one.
  const messages = useMemo(
    () => room.messages.filter(({ id, parentId }) => (parentId === null ? id : parentId) === threadId),
    [room.messages, threadId],
  );
  const first = messages.find(({ parentId }) => parentId === null);
  const { start, showMore, onScrolled } = useShownItems(useMemo(() => messages.map(({ id }) => id), [messages]));

  // A thread from before the loaded history may lack its first message, or replies between the two.
  const startedAt = EventIdSchema.safeParse(threadId).success ? timeOfEventId(threadId) : null;
  // An address can hold any id. Nothing was said before the room was made, give or take two clocks.
  const isPossible = startedAt !== null && startedAt.getTime() >= Date.parse(room.createdAt) - CLOCKS_DIFFER_MS;
  const isPartial = isPossible && !room.atStart && startedAt.getTime() < Date.parse(room.from);
  const { busy, error, attempt } = useAttempt();
  const load = () => attempt(() => (startedAt ? store.loadOlder(room.id, startedAt) : Promise.resolve()));
  const loadNow = useEffectEvent(() => void load());
  useEffect(() => {
    if (isPartial) loadNow();
  }, [isPartial]);

  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => title.current?.focus({ preventScroll: true }), []);

  const { scroller, list, onScroll, isAtBottom } = useStickyScroll({
    sending: sending.map(({ clientId }) => clientId),
    onTop: () => start > 0 && showMore(),
  });

  return (
    <Stack as="aside" aria-label="Thread" direction="column" gap="0" h="full">
      <Flex align="center" gap="2" px={{ base: "2", md: "4" }} minH="12" borderBottomWidth="1px" flexShrink="0">
        {covers && (
          <BackLink to="room" roomId={room.id} aria-label={`Back to ${room.name}`}>
            <IconArrowLeft />
          </BackLink>
        )}
        <Heading size="md" ref={title} tabIndex={-1} outline="none" flex="1">
          Thread
        </Heading>
        {!covers && (
          <BackLink to="room" roomId={room.id} aria-label="Close thread">
            <IconX />
          </BackLink>
        )}
      </Flex>
      <Box
        ref={scroller}
        role="region"
        aria-label="Messages in this thread"
        tabIndex={0}
        flex="1"
        minH="0"
        overflowY="auto"
        overflowAnchor="none"
        px={{ base: "3", md: "4" }}
        py="3"
        onScroll={(event) => {
          onScroll(event);
          onScrolled(isAtBottom());
        }}
      >
        {(busy || (!first && !caughtUp && !offline)) && (
          <Center role="status" py="2">
            <Spinner size="sm" />
            <VisuallyHidden>Loading the thread</VisuallyHidden>
          </Center>
        )}
        {error !== null && (
          <ErrorAlert message={error}>
            <Button size="sm" variant="outline" onClick={() => void load()}>
              Try again
            </Button>
          </ErrorAlert>
        )}
        {!first && !isPartial && caughtUp && <Text color="fg.muted">This thread isn't here.</Text>}
        {start > 0 && (
          <Center pb="3">
            <Button size={{ base: "sm", md: "xs" }} variant="ghost" onClick={showMore}>
              Load older messages
            </Button>
          </Center>
        )}
        <Stack as="ul" ref={list} direction="column" gap="3" listStyleType="none">
          {messages.slice(start).map((message) => (
            <MessageItem key={message.id} message={message} author={nameOf(room.members, message.authorId)} isAutomation={isAutomation(room.members, message.authorId)} myId={me?.principalId} today={today} />
          ))}
          {sending.map((message) => (
            <SendingMessage key={message.clientId} message={message} />
          ))}
          {answers.map((answer) => (
            <PendingAnswer key={answer.id} answer={answer} members={room.members} />
          ))}
        </Stack>
      </Box>
      {first && children}
    </Stack>
  );
}
