import { Box, Flex, Heading, Stack, Text, useMediaQuery } from "@chakra-ui/react";
import { PERMISSIONS } from "@maple/schema";
import { IconArrowLeft, IconLock } from "@tabler/icons-react";
import { useLocation } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { useSession } from "~/domains/identity";
import { threadLinkId } from "../hooks/timeline";
import { useChatStore } from "../hooks/useChat";
import { useToday } from "../hooks/useToday";
import type { RoomView } from "../store/chatStore";
import Announcer from "./Announcer";
import BackLink from "./BackLink";
import Composer from "./Composer";
import JoinRoom from "./JoinRoom";
import MessageTimeline from "./MessageTimeline";
import ThreadPanel from "./ThreadPanel";

export default function OpenRoom({ room, thread }: { room: RoomView; thread?: string }) {
  const store = useChatStore();
  const { session, can } = useSession();
  // One for both lists.
  const today = useToday();
  const me = room.members.find(({ principalId }) => principalId === session.memberId);
  const people = room.members.filter(({ kind, removed }) => kind === "member" && !removed).length;

  // What is new is counted from my marker as it was when the room opened, or when I joined it.
  const [meAtOpen, setMeAtOpen] = useState(me);
  if (!meAtOpen && me) setMeAtOpen(me);

  // The threads opened since then, with their newest reply when they were last looked at.
  const [seenThreads, setSeenThreads] = useState<Readonly<Record<string, string>>>({});
  const [shownThread, setShownThread] = useState(thread);
  if (shownThread !== thread) {
    setShownThread(thread);
    if (shownThread !== undefined) {
      const newest = room.messages.filter(({ parentId }) => parentId === shownThread).at(-1);
      setSeenThreads({ ...seenThreads, [shownThread]: newest?.id ?? shownThread });
    }
  }

  // Beside the room only where there is space for both. Otherwise over it, so the room keeps its place.
  const [fitsThread] = useMediaQuery(["(min-width: 80rem)"], { ssr: false });
  const covered = thread !== undefined && !fitsThread;

  // Focus goes into a thread that opens (ThreadPanel), and back to its link when it closes.
  const title = useRef<HTMLHeadingElement>(null);
  const link = useLocation({ select: ({ state }) => state.threadLink });
  const opened = useRef<{ thread: string; link: string | undefined } | null>(null);
  useEffect(() => {
    const closed = opened.current;
    // Leaving, the history's state can change a moment before the address does.
    const usedLink = link ?? (closed?.thread === thread ? closed?.link : undefined);
    opened.current = thread === undefined ? null : { thread, link: usedLink };
    if (!closed || thread !== undefined) return;
    // The row of an old thread goes once the thread is loaded, and the message has the link then.
    const used = document.getElementById(closed.link ?? "") ?? document.getElementById(threadLinkId(closed.thread));
    (used ?? title.current)?.focus({ preventScroll: true });
  }, [thread, link]);

  function footer(placeholder: string, parentId: string | null) {
    if (!me) return room.visibility === "public" ? <JoinRoom roomId={room.id} name={room.name} /> : null;
    if (!can(PERMISSIONS.CREATE_MESSAGE_SELF)) return null;
    return <Composer placeholder={placeholder} place={`${room.id} ${parentId ?? ""}`} onSend={(body) => void store.post(room.id, body, parentId)} />;
  }

  return (
    <Flex h="full" position="relative">
      <Announcer room={room} />
      <Stack direction="column" gap="0" flex="1" minW="0" h="full" visibility={covered ? "hidden" : undefined}>
        <Flex align="center" gap="2" px={{ base: "2", md: "4" }} minH="12" borderBottomWidth="1px" flexShrink="0">
          <BackLink to="rooms" roomId={room.id} display={{ md: "none" }} aria-label="Back to rooms">
            <IconArrowLeft />
          </BackLink>
          {room.visibility === "private" && <IconLock size="1em" role="img" aria-label="Private" />}
          <Heading size="md" ref={title} tabIndex={-1} outline="none" truncate>
            {room.name}
          </Heading>
          <Text color="fg.muted" fontSize="sm" flexShrink="0" ms="auto">
            {people === 1 ? "1 person" : `${people} people`}
          </Text>
        </Flex>
        <MessageTimeline room={room} me={me} meAtOpen={meAtOpen} seenThreads={seenThreads} openThread={thread} covered={covered} today={today} />
        {footer(`Message ${room.name}`, null)}
      </Stack>
      {thread !== undefined && (
        <Box
          position={covered ? "absolute" : "static"}
          inset="0"
          w={covered ? "full" : "96"}
          flexShrink="0"
          bg="bg"
          borderLeftWidth={covered ? undefined : "1px"}
        >
          <ThreadPanel key={thread} room={room} me={me} threadId={thread} covers={covered} today={today}>
            {footer("Reply", thread)}
          </ThreadPanel>
        </Box>
      )}
    </Flex>
  );
}
