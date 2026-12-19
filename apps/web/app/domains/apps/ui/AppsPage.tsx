import { Button, Heading, Stack } from "@chakra-ui/react";
import { useConnectedApps, useRegisteredApps } from "@maple/connected-apps";
import { PERMISSIONS, type RegisteredApp } from "@maple/schema";
import { useState } from "react";
import { useSession } from "~/domains/identity";
import { APPS_HEADING_ID } from "../hooks/appsHeading";
import AppList from "./AppList";
import ConnectedAppRow from "./ConnectedAppRow";
import RegisterAppDialog from "./RegisterAppDialog";
import RegisteredAppRow from "./RegisteredAppRow";
import RemoveAppDialog from "./RemoveAppDialog";

type OpenDialog = { action: "register" } | { action: "remove"; app: RegisteredApp };

/**
 * The apps a person allowed, for everyone, and the household's registered apps, for those who may see them.
 * `cognitoDomain` is null with the dev provider, which has no sign-in server for an app to use.
 */
export default function AppsPage({ cognitoDomain }: { cognitoDomain: string | null }) {
  const { can } = useSession();
  const canRead = can(PERMISSIONS.READ_APP_HOUSEHOLD);
  const canRemove = can(PERMISSIONS.REMOVE_APP_HOUSEHOLD);
  const connected = useConnectedApps();
  const registered = useRegisteredApps({ enabled: canRead });
  // The dialogs belong to the page, not a row: the lists refresh under them, and a row can go while a secret or an error shows.
  const [dialog, setDialog] = useState<OpenDialog | null>(null);
  const close = () => setDialog(null);

  return (
    <Stack direction="column" gap="8" p={{ base: "4", md: "6" }} maxW="4xl" mx="auto">
      <Stack direction="row" wrap="wrap" justify="space-between" align="center" gap="3">
        <Heading as="h1" size="lg" id={APPS_HEADING_ID} tabIndex={-1} outline="none">
          Apps
        </Heading>
        {can(PERMISSIONS.CREATE_APP_HOUSEHOLD) && <Button onClick={() => setDialog({ action: "register" })}>Register an app</Button>}
      </Stack>

      <AppList
        title="Apps you've allowed"
        query={connected}
        emptyText="You haven't allowed any apps. To connect one, start from the app itself."
        renderApp={(app) => <ConnectedAppRow key={app.id} app={app} />}
      />
      {canRead && (
        <AppList
          title="Registered in this household"
          query={registered}
          emptyText="No apps are registered."
          renderApp={(app) => (
            <RegisteredAppRow key={app.id} app={app} onRemove={canRemove ? () => setDialog({ action: "remove", app }) : undefined} />
          )}
        />
      )}

      {dialog?.action === "register" && <RegisterAppDialog cognitoDomain={cognitoDomain} onClose={close} />}
      {dialog?.action === "remove" && <RemoveAppDialog app={dialog.app} onClose={close} />}
    </Stack>
  );
}
