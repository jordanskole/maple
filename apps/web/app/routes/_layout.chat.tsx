import { createFileRoute } from "@tanstack/react-router";
import { ChatPage } from "~/domains/chat";

export const Route = createFileRoute("/_layout/chat")({
  component: ChatPage,
});
