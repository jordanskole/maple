import { createFileRoute } from "@tanstack/react-router";
import { RoomPage } from "~/domains/chat";

export const Route = createFileRoute("/_layout/chat/$roomId")({
  component: RoomRoute,
});

function RoomRoute() {
  return <RoomPage roomId={Route.useParams().roomId} />;
}
