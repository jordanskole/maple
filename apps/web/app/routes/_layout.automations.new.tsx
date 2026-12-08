import { createFileRoute } from "@tanstack/react-router";
import { AutomationBuilder } from "~/domains/automations";

export const Route = createFileRoute("/_layout/automations/new")({
  component: AutomationBuilder,
});
