import { createFileRoute } from "@tanstack/react-router";
import { TeamPage } from "~/domains/team";

export const Route = createFileRoute("/_layout/team")({
  component: TeamPage,
});
