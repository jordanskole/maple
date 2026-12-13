import { Box, Button, Center, Flex, Spinner, Stack, Text, useMediaQuery, VisuallyHidden } from "@chakra-ui/react";
import { Navigate, useParams } from "@tanstack/react-router";
import { useEffect } from "react";
import ErrorAlert from "~/lib/ErrorAlert";
import { useChat, useChatStore } from "../hooks/useChat";
import RoomList from "./RoomList";

/** The rooms, beside the open one (`children`), or on a phone in place of it. */
export default function ChatPage({ children }: { children: React.ReactNode }) {
  const store = useChatStore();
  const { status, offline, rooms } = useChat();
  const { roomId } = useParams({ strict: false });
  const [fitsBoth] = useMediaQuery(["(min-width: 48rem)"], { ssr: false });

  useEffect(() => {
    const watch = () => store.setWatching(document.visibilityState === "visible");
    watch();
    document.addEventListener("visibilitychange", watch);
    return () => {
      document.removeEventListener("visibilitychange", watch);
      store.setWatching(false);
    };
  }, [store]);

  if (status === "failed") {
    return (
      <Box p="4" maxW="xl" mx="auto">
        <ErrorAlert message="Chat couldn't open." detail="Messages that weren't sent yet are kept while this page is open.">
          <Button size="sm" variant="outline" onClick={() => void store.start()}>
            Try again
          </Button>
        </ErrorAlert>
      </Box>
    );
  }

  if (status === "opening") {
    return (
      <Center h="full" role="status">
        <Spinner />
        <VisuallyHidden>Opening chat</VisuallyHidden>
      </Center>
    );
  }

  const firstRoom = rooms[0];
  return (
    <Stack direction="column" h="full" gap="0">
      {roomId === undefined && fitsBoth && firstRoom && <Navigate to="/chat/$roomId" params={{ roomId: firstRoom.id }} replace />}
      {offline && (
        <Text role="status" px="4" py="1" fontSize="xs" color="fg.muted" bg="bg.subtle" borderBottomWidth="1px">
          Can't reach Maple right now, so this may be behind.
        </Text>
      )}
      <Flex flex="1" minH="0">
        <Box
          display={{ base: roomId === undefined ? "block" : "none", md: "block" }}
          w={{ base: "full", md: "60" }}
          flexShrink="0"
          overflow="auto"
          borderRightWidth={{ md: "1px" }}
        >
          <RoomList />
        </Box>
        {roomId !== undefined && (
          <Box flex="1" minW="0">
            {children}
          </Box>
        )}
      </Flex>
    </Stack>
  );
}
