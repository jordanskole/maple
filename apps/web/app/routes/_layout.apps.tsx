import { createFileRoute } from "@tanstack/react-router";
import { AppsPage } from "~/domains/apps";
import { getCognitoDomain } from "~/lib/identity";

export const Route = createFileRoute("/_layout/apps")({
  component: AppsRoute,
});

function AppsRoute() {
  return <AppsPage cognitoDomain={getCognitoDomain()} />;
}
