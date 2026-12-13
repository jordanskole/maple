import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { RoomPage } from "~/domains/chat";

export const Route = createFileRoute("/_layout/chat/$roomId")({
  // An address with anything else in it still opens the room.
  validateSearch: z.object({ thread: z.string().optional().catch(undefined) }),
  component: RoomRoute,
});

function RoomRoute() {
  return <RoomPage roomId={Route.useParams().roomId} thread={Route.useSearch().thread} />;
}
