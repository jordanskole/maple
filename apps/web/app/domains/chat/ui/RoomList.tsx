import { Badge, Box, Button, Heading, Stack, Text, VisuallyHidden } from "@chakra-ui/react";
import { IconLock } from "@tabler/icons-react";
import { Link, useParams, useSearch } from "@tanstack/react-router";
import { useChat } from "../hooks/useChat";

export default function RoomList() {
  const { rooms, caughtUp } = useChat();
  const { roomId } = useParams({ strict: false });
  const isInThread = useSearch({ strict: false, select: ({ thread }) => thread !== undefined });

  return (
    <Stack as="nav" aria-label="Rooms" direction="column" gap="1" p="2">
      <Heading size="sm" px="3" py="2">
        Rooms
      </Heading>
      {caughtUp && rooms.length === 0 && (
        <Text color="fg.muted" px="3">
          No rooms yet.
        </Text>
      )}
      {rooms.map((room) => {
        // A link to where I am already adds nothing to the history.
        const isHere = room.id === roomId && !isInThread;
        return (
          <Button
            key={room.id}
            asChild
            variant="ghost"
            justifyContent="flex-start"
            h="auto"
            minH={{ base: "11", md: "9" }}
            px="3"
            py="1.5"
            whiteSpace="normal"
            textAlign="start"
            _currentPage={{ bg: "bg.muted" }}
          >
            <Link
              to="/chat/$roomId"
              params={{ roomId: room.id }}
              replace={isHere}
              // Only with no room open is the list a page of its own, to go back to.
              state={(before) => (isHere ? before : { openedFrom: roomId === undefined ? "rooms" : undefined })}
            >
              {room.visibility === "private" && <IconLock role="img" aria-label="Private" />}
              <Box as="span" flex="1" minW="0" overflowWrap="anywhere" fontWeight={room.unread > 0 ? "bold" : "normal"}>
                {room.name}
              </Box>
              {room.unread > 0 && (
                <Badge colorPalette="blue" variant="solid" rounded="full">
                  {room.unread}
                  <VisuallyHidden> unread</VisuallyHidden>
                </Badge>
              )}
            </Link>
          </Button>
        );
      })}
    </Stack>
  );
}
