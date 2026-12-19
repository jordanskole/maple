import { AutomationsProvider } from "@maple/automations";
import { CalendarProvider } from "@maple/calendar";
import { ConnectedAppsProvider } from "@maple/connected-apps";
import { TeamProvider } from "@maple/team";
import { createFileRoute, Outlet } from "@tanstack/react-router";
import { ChatProvider } from "~/domains/chat";
import { Layout } from "~/domains/layout";
import { getApiClient } from "~/lib/api";

export const Route = createFileRoute("/_layout")({
  component: LayoutRoute,
});

function LayoutRoute() {
  return (
    <TeamProvider client={getApiClient()}>
      <AutomationsProvider client={getApiClient()}>
        <ChatProvider client={getApiClient()}>
          <CalendarProvider client={getApiClient()}>
            <ConnectedAppsProvider client={getApiClient()}>
              <Layout>
                <Outlet />
              </Layout>
            </ConnectedAppsProvider>
          </CalendarProvider>
        </ChatProvider>
      </AutomationsProvider>
    </TeamProvider>
  );
}
