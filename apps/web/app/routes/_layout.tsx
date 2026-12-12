import { TeamProvider } from "@maple/team";
import { createFileRoute, Outlet } from "@tanstack/react-router";
import { AutomationsProvider } from "~/domains/automations";
import { ConversationProvider } from "~/domains/chat";
import { Layout } from "~/domains/layout";
import { getApiClient } from "~/lib/api";

export const Route = createFileRoute("/_layout")({
  component: LayoutRoute,
});

function LayoutRoute() {
  return (
    <TeamProvider client={getApiClient()}>
      <AutomationsProvider client={getApiClient()}>
        <ConversationProvider>
          <Layout>
            <Outlet />
          </Layout>
        </ConversationProvider>
      </AutomationsProvider>
    </TeamProvider>
  );
}
