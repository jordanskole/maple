import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { ConnectionsPage } from "~/domains/connections";

export const Route = createFileRoute("/_layout/connections/")({
  validateSearch: z.object({ notice: z.literal("failed").optional().catch(undefined) }),
  component: ConnectionsRoute,
});

function ConnectionsRoute() {
  const { notice } = Route.useSearch();
  return <ConnectionsPage failedNotice={notice === "failed"} />;
}
