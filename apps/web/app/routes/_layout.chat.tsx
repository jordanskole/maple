import { createFileRoute, Outlet } from "@tanstack/react-router";
import { ChatPage } from "~/domains/chat";

export const Route = createFileRoute("/_layout/chat")({
  component: ChatRoute,
});

function ChatRoute() {
  return (
    <ChatPage>
      <Outlet />
    </ChatPage>
  );
}
