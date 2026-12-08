import { createFileRoute, Outlet } from "@tanstack/react-router";
import { ConversationProvider } from "~/domains/chat";
import { Layout } from "~/domains/layout";

export const Route = createFileRoute("/_layout")({
  component: LayoutRoute,
});

function LayoutRoute() {
  return (
    <ConversationProvider>
      <Layout>
        <Outlet />
      </Layout>
    </ConversationProvider>
  );
}
