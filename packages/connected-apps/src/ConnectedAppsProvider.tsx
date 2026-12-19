import type { ApiClient } from "@maple/identity";
import type { ReactNode } from "react";
import { ConnectedAppsClientContext } from "./context.js";

/** Gives the connected apps hooks the API client for the current session. Create it inside a `QueryClientProvider`. */
export function ConnectedAppsProvider({ client, children }: { client: ApiClient; children: ReactNode }) {
  return <ConnectedAppsClientContext.Provider value={client}>{children}</ConnectedAppsClientContext.Provider>;
}
