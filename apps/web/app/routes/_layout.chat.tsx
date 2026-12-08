import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/_layout/chat")({
  component: () => <p>Chat (coming in the next task)</p>,
});
