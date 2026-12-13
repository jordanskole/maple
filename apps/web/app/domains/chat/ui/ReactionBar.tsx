import { Button, Stack, Text } from "@chakra-ui/react";
import { REACTION_EMOJI, type ChatMessage, type ReactRequest } from "@maple/schema";

/** A message's reactions. Without `onToggle` they can only be read. */
export default function ReactionBar({
  reactions,
  myId,
  busy,
  error,
  onToggle,
}: {
  reactions: ChatMessage["reactions"];
  myId: string | undefined;
  busy: boolean;
  error: string | null;
  onToggle?: (emoji: ReactRequest["emoji"]) => void;
}) {
  if (reactions.length === 0 && error === null) return null;

  return (
    <Stack direction="row" wrap="wrap" align="center" gap="1" mt="1">
      {reactions.map(({ emoji, principalIds }) => {
        const count = principalIds.length;
        const isMine = myId !== undefined && principalIds.includes(myId);
        // One stored when the picker held others can't be sent again.
        const known = REACTION_EMOJI.find((each) => each === emoji);
        if (!onToggle || !known) {
          return (
            <Text key={emoji} fontSize="sm" px="2" borderWidth="1px" rounded="full">
              {`${emoji} ${count}`}
            </Text>
          );
        }
        return (
          <Button
            key={emoji}
            size={{ base: "sm", md: "xs" }}
            variant={isMine ? "subtle" : "outline"}
            colorPalette={isMine ? "blue" : undefined}
            rounded="full"
            aria-pressed={isMine}
            aria-label={`${emoji}, ${count} ${count === 1 ? "person" : "people"}${isMine ? ", including you" : ""}`}
            // Not `disabled`, which would drop the focus.
            aria-disabled={busy}
            onClick={() => onToggle(known)}
          >
            {emoji} {count}
          </Button>
        );
      })}
      {error !== null && (
        <Text role="alert" color="fg.error" fontSize="sm">
          {error}
        </Text>
      )}
    </Stack>
  );
}
