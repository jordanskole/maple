import { Flex, Heading, Stack, Text } from "@chakra-ui/react";
import { PERMISSIONS } from "@maple/schema";
import { IconArrowLeft, IconLock } from "@tabler/icons-react";
import { useState } from "react";
import { useSession } from "~/domains/identity";
import { useChatStore } from "../hooks/useChat";
import { useToday } from "../hooks/useToday";
import type { RoomView } from "../store/chatStore";
import Announcer from "./Announcer";
import BackLink from "./BackLink";
import Composer from "./Composer";
import JoinRoom from "./JoinRoom";
import MessageTimeline from "./MessageTimeline";

export default function OpenRoom({ room }: { room: RoomView }) {
  const store = useChatStore();
  const { session, can } = useSession();
  const today = useToday();
  const me = room.members.find(({ principalId }) => principalId === session.memberId);
  const people = room.members.filter(({ kind, removed }) => kind === "member" && !removed).length;

  // What is new is counted from my marker as it was when the room opened, or when I joined it.
  const [meAtOpen, setMeAtOpen] = useState(me);
  if (!meAtOpen && me) setMeAtOpen(me);

  function footer() {
    if (!me) return room.visibility === "public" ? <JoinRoom roomId={room.id} name={room.name} /> : null;
    if (!can(PERMISSIONS.CREATE_MESSAGE_SELF)) return null;
    return <Composer placeholder={`Message ${room.name}`} place={`${room.id} `} onSend={(body) => void store.post(room.id, body, null)} />;
  }

  return (
    <Flex h="full" position="relative">
      <Announcer room={room} />
      <Stack direction="column" gap="0" flex="1" minW="0" h="full">
        <Flex align="center" gap="2" px={{ base: "2", md: "4" }} minH="12" borderBottomWidth="1px" flexShrink="0">
          <BackLink to="rooms" roomId={room.id} display={{ md: "none" }} aria-label="Back to rooms">
            <IconArrowLeft />
          </BackLink>
          {room.visibility === "private" && <IconLock size="1em" role="img" aria-label="Private" />}
          <Heading size="md" truncate>
            {room.name}
          </Heading>
          <Text color="fg.muted" fontSize="sm" flexShrink="0" ms="auto">
            {people === 1 ? "1 person" : `${people} people`}
          </Text>
        </Flex>
        <MessageTimeline room={room} me={me} meAtOpen={meAtOpen} today={today} />
        {footer()}
      </Stack>
    </Flex>
  );
}
