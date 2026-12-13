import { Center, Spinner, VisuallyHidden } from "@chakra-ui/react";
import { useSession } from "~/domains/identity";
import { useChat } from "../hooks/useChat";
import LeaveRoom from "./LeaveRoom";
import OpenRoom from "./OpenRoom";

/** The room at an address, or the room list if I can't read it, or no longer can. `thread` is its open thread. */
export default function RoomPage({ roomId, thread }: { roomId: string; thread?: string }) {
  const { session } = useSession();
  const { rooms, caughtUp, offline } = useChat();
  const room = rooms.find(({ id }) => id === roomId);
  if (!room && !caughtUp) {
    // The cache doesn't have it. ChatPage says when it can't be asked for.
    if (offline) return null;
    return (
      <Center h="full" role="status">
        <Spinner />
        <VisuallyHidden>Looking for this room</VisuallyHidden>
      </Center>
    );
  }
  if (!room) return <LeaveRoom key={thread ?? ""} />;
  // Another room starts over: what was new when it opened, and where it was scrolled to.
  return <OpenRoom key={`${session.memberId} ${roomId}`} room={room} thread={thread} />;
}
