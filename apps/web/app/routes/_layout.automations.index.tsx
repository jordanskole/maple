import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/_layout/automations/")({
  component: () => <p>Automations (coming in the next task)</p>,
});
