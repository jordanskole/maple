import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/_layout/automations/new")({
  component: () => <p>New automation (coming in the next task)</p>,
});
