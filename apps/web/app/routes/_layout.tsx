import { CalendarProvider } from "@maple/calendar";
import { TeamProvider } from "@maple/team";
import { createFileRoute, Outlet } from "@tanstack/react-router";
import { AutomationsProvider } from "~/domains/automations";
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
            <Layout>
              <Outlet />
            </Layout>
          </CalendarProvider>
        </ChatProvider>
      </AutomationsProvider>
    </TeamProvider>
  );
}
