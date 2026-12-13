import { Text } from "@chakra-ui/react";
import { seenBy, type ChatMessage } from "@maple/schema";
import { useContext } from "react";
import { MembersContext } from "../hooks/membersContext";
import { nameOf } from "../hooks/names";

/** The other people who have read as far as a message. `saysNobody`: someone asked, so say it when there are none. */
export default function SeenBy({
  message,
  myId,
  saysNobody,
}: {
  message: ChatMessage;
  myId: string | undefined;
  saysNobody: boolean;
}) {
  const members = useContext(MembersContext);
  const names = seenBy(message, members).flatMap(({ principalId }) => (principalId === myId ? [] : nameOf(members, principalId)));
  if (names.length === 0 && !saysNobody) return null;

  return (
    <Text color="fg.muted" fontSize="xs" mt="1" role={saysNobody ? "status" : undefined}>
      {names.length === 0 ? "Nobody else has seen this yet." : `Seen by ${names.join(", ")}`}
    </Text>
  );
}
