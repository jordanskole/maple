import { Box, Button, Input, Stack, Text } from "@chakra-ui/react";
import { useState } from "react";
import { useMatrixRoom } from "../hooks/useMatrixRoom";
import SignInForm from "./SignInForm";

export default function ProbeRoom({ homeserverUrl }: { homeserverUrl: string }) {
  const room = useMatrixRoom(homeserverUrl);
  const [text, setText] = useState("");
  const [sendError, setSendError] = useState<string>();

  async function submit() {
    const body = text;
    setText("");
    setSendError(undefined);
    try {
      await room.send(body);
    } catch (cause) {
      // Put the text back so nothing typed is lost, and say why.
      setText((current) => (current === "" ? body : current));
      setSendError(cause instanceof Error ? cause.message : String(cause));
    }
  }

  if (room.status !== "ready") {
    return (
      <Stack gap="3">
        <SignInForm busy={room.status === "signing-in"} onSignIn={(u, p) => void room.signIn(u, p)} />
        {room.error && <Text color="fg.error">{room.error}</Text>}
      </Stack>
    );
  }

  return (
    <Stack gap="3" flex="1" minH="0">
      <Stack direction="row" justify="space-between" align="center">
        <Text fontSize="sm" color="fg.muted">
          Signed in as {room.userId}
        </Text>
        <Button size="xs" variant="outline" onClick={room.signOut}>
          Sign out
        </Button>
      </Stack>
      <Box flex="1" minH="0" overflow="auto" borderWidth="1px" rounded="md" p="3" data-testid="probe-messages">
        {room.messages.length === 0 && <Text color="fg.muted">No messages yet.</Text>}
        {room.messages.map((m) => (
          <Text key={m.id}>
            <Text as="span" fontWeight="semibold">
              {m.sender}
            </Text>
            : {m.body}
          </Text>
        ))}
      </Box>
      <Stack
        as="form"
        direction="row"
        gap="2"
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <Input value={text} onChange={(e) => setText(e.target.value)} placeholder="Message" aria-label="Message" />
        <Button type="submit" disabled={text.trim() === ""}>
          Send
        </Button>
      </Stack>
      {sendError && <Text color="fg.error">Not sent: {sendError}</Text>}
    </Stack>
  );
}
