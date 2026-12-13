import { IconButton, type IconButtonProps } from "@chakra-ui/react";
import { Link, useLocation, useRouter } from "@tanstack/react-router";
import { useRef } from "react";
import type { OpenedFrom } from "../hooks/openedFrom";

/**
 * From a thread to its room, or from a room to the list. If that is the entry before this one it goes back to it, so
 * the browser's own Back has nothing extra to pass. Otherwise it takes this one's place.
 */
export default function BackLink({ to, roomId, ...props }: { to: OpenedFrom; roomId: string } & IconButtonProps) {
  const { children, ...button } = props;
  const router = useRouter();
  const isBefore = useLocation({ select: ({ state }) => state.openedFrom === to });
  // Going back takes a moment, and a second press would go back twice.
  const isLeaving = useRef(false);

  function onClick(event: React.MouseEvent) {
    if (!isBefore || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    if (isLeaving.current) return;
    isLeaving.current = true;
    router.history.back();
  }

  return (
    <IconButton asChild variant="ghost" size="sm" {...button}>
      {to === "rooms" ? (
        <Link to="/chat" replace onClick={onClick}>
          {children}
        </Link>
      ) : (
        <Link to="/chat/$roomId" params={{ roomId }} replace onClick={onClick}>
          {children}
        </Link>
      )}
    </IconButton>
  );
}
