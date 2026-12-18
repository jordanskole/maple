import { VisuallyHidden } from "@chakra-ui/react";
import { unescapeMarkdown } from "@maple/schema";
import { useState } from "react";
import { useSession } from "~/domains/identity";
import { nameOf } from "../hooks/names";
import type { RoomView } from "../store/chatStore";

/** Tells a screen reader what others say from the time the room opened. The list itself would also read out older pages and streams. */
export default function Announcer({ room }: { room: RoomView }) {
  const { session } = useSession();
  const [newestAtOpen] = useState(room.messages.at(-1)?.id ?? "");
  const latest = room.messages.filter(({ id, authorId }) => id > newestAtOpen && authorId !== session.memberId).at(-1);

  return (
    <VisuallyHidden role="status" data-testid="announcer">
      {latest && `${nameOf(room.members, latest.authorId)}: ${unescapeMarkdown(latest.body).slice(0, 300)}`}
    </VisuallyHidden>
  );
}
