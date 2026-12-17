import type { ApiClient } from "@maple/identity";
import type { ReactNode } from "react";
import { AutomationsClientContext } from "./context.js";

/** Gives the automations hooks the API client for the current session. Create it inside a `QueryClientProvider`. */
export function AutomationsProvider({ client, children }: { client: ApiClient; children: ReactNode }) {
  return <AutomationsClientContext.Provider value={client}>{children}</AutomationsClientContext.Provider>;
}
