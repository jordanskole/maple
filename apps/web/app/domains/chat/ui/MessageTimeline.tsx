import { Box, Button, Flex, Separator, Stack, Text } from "@chakra-ui/react";
import type { RoomMember } from "@maple/schema";
import { Fragment, useMemo, useState } from "react";
import ErrorAlert from "~/lib/ErrorAlert";
import { MembersContext } from "../hooks/membersContext";
import { isAutomation, nameOf } from "../hooks/names";
import { timelineOf } from "../hooks/timeline";
import { useAnswers } from "../hooks/useAnswers";
import { useAttempt } from "../hooks/useAttempt";
import { useChat, useChatStore } from "../hooks/useChat";
import { useReadMarker } from "../hooks/useReadMarker";
import { useShownItems } from "../hooks/useShownItems";
import { useStickyScroll } from "../hooks/useStickyScroll";
import type { RoomView } from "../store/chatStore";
import MessageItem from "./MessageItem";
import OldThreadRow from "./OldThreadRow";
import PendingAnswer from "./PendingAnswer";
import SendingMessage from "./SendingMessage";

/** A room's messages. `covered`: a thread is over it, so nobody is reading it. */
export default function MessageTimeline({
  room,
  me,
  meAtOpen,
  seenThreads,
  openThread,
  covered,
  today,
}: {
  room: RoomView;
  me: RoomMember | undefined;
  meAtOpen: RoomMember | undefined;
  seenThreads: Readonly<Record<string, string>>;
  openThread: string | undefined;
  covered: boolean;
  today: string;
}) {
  const store = useChatStore();
  const sending = useChat().sending.filter(({ roomId, parentId }) => roomId === room.id && parentId === null);
  const answers = useAnswers(room.id, null);
  const [seenLive, setSeenLive] = useState<ReadonlySet<string>>(new Set());
  const { items, firstNew } = useMemo(
    () => timelineOf(room, meAtOpen, seenThreads, openThread, seenLive),
    [room, meAtOpen, seenThreads, openThread, seenLive],
  );
  const latest = items.flatMap((item) => (item.kind === "message" ? item.message : [])).at(-1);

  const { start, showMore, onScrolled } = useShownItems(
    useMemo(() => items.map((item) => (item.kind === "message" ? item.message.id : item.reply.id)), [items]),
  );
  const older = useAttempt();
  /** What is loaded and not shown comes first. Asking the server shows more of what it brings, too. */
  function loadOlder() {
    showMore();
    if (start === 0) void older.attempt(() => store.loadOlder(room.id));
  }
  const { scroller, list, onScroll, isAtBottom } = useStickyScroll({
    sending: sending.map(({ clientId }) => clientId),
    // After a failure it waits to be asked.
    onTop: () => (start > 0 || (!room.atStart && older.error === null)) && loadOlder(),
  });
  const checkRead = useReadMarker(
    room,
    me,
    () => !covered && isAtBottom(),
    (ids) => setSeenLive((before) => new Set([...before, ...ids])),
  );

  return (
    <Box
      ref={scroller}
      role="region"
      aria-label={`Messages in ${room.name}`}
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
        checkRead();
      }}
    >
      {(start > 0 || !room.atStart) && (
        <Stack direction="column" align="center" gap="2" pb="3">
          <Button size={{ base: "sm", md: "xs" }} variant="ghost" loading={older.busy} onClick={loadOlder}>
            Load older messages
          </Button>
          {older.error && <ErrorAlert message={older.error} />}
        </Stack>
      )}
      {room.atStart && items.length === 0 && sending.length === 0 && (
        <Text color="fg.muted" textAlign="center" py="10">
          No messages yet. Say hello.
        </Text>
      )}
      <MembersContext value={room.members}>
        <Stack as="ul" ref={list} direction="column" gap="3" listStyleType="none">
          {items.slice(start).map((item) => {
            const id = item.kind === "message" ? item.message.id : item.reply.id;
            return (
              <Fragment key={id}>
                {id === firstNew && (
                  <Flex as="li" align="center" gap="3" color="fg.error" fontSize="xs" fontWeight="semibold">
                    <Separator flex="1" borderColor="border.error" />
                    New
                    <Separator flex="1" borderColor="border.error" />
                  </Flex>
                )}
                {item.kind === "message" ? (
                  <MessageItem
                    message={item.message}
                    author={nameOf(room.members, item.message.authorId)}
                    isAutomation={isAutomation(room.members, item.message.authorId)}
                    myId={me?.principalId}
                    today={today}
                    replies={item.replies}
                    newReplies={item.newReplies}
                    isLatest={item.message === latest}
                  />
                ) : (
                  <OldThreadRow reply={item.reply} first={item.first} threadId={item.threadId} members={room.members} />
                )}
              </Fragment>
            );
          })}
          {sending.map((message) => (
            <SendingMessage key={message.clientId} message={message} />
          ))}
          {answers.map((answer) => (
            <PendingAnswer key={answer.id} answer={answer} members={room.members} />
          ))}
        </Stack>
      </MembersContext>
    </Box>
  );
}
