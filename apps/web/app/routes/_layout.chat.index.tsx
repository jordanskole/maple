import { createFileRoute } from "@tanstack/react-router";

/** Only the room list, which ChatPage shows. */
export const Route = createFileRoute("/_layout/chat/")({
  component: () => null,
});
