import { ConnectedAppsProvider } from "@maple/connected-apps";
import { createFileRoute } from "@tanstack/react-router";
import { ConnectPage } from "~/domains/apps";
import { getApiClient } from "~/lib/api";
import { getCognitoDomain } from "~/lib/identity";

// Outside _layout: no sidebar, because an app sent the person here to answer one question.
export const Route = createFileRoute("/connect")({
  component: ConnectRoute,
});

function ConnectRoute() {
  return (
    <ConnectedAppsProvider client={getApiClient()}>
      {/* The address as the app sent it. The router's own search has parsed values, which would change `state`. */}
      <ConnectPage search={window.location.search} cognitoDomain={getCognitoDomain()} />
    </ConnectedAppsProvider>
  );
}
