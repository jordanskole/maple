import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useCallback } from "react";
import { GmailReturnPage } from "~/domains/connections";

export const Route = createFileRoute("/_layout/connections/gmail")({
  component: GmailReturnRoute,
});

function GmailReturnRoute() {
  const navigate = useNavigate();
  const done = useCallback(
    (failed: boolean) => void navigate({ to: "/connections", search: failed ? { notice: "failed" } : {}, replace: true }),
    [navigate],
  );
  // The address as Google sent it: the router's parsed search could change the code or the state.
  return <GmailReturnPage search={window.location.search} onDone={done} />;
}
