import { createFileRoute } from "@tanstack/react-router";
import { AutomationPage } from "~/domains/automations";

export const Route = createFileRoute("/_layout/automations/$id")({
  component: AutomationRoute,
});

function AutomationRoute() {
  return <AutomationPage id={Route.useParams().id} />;
}
