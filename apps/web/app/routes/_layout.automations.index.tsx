import { createFileRoute } from "@tanstack/react-router";
import { AutomationsPage } from "~/domains/automations";

export const Route = createFileRoute("/_layout/automations/")({
  component: AutomationsPage,
});
