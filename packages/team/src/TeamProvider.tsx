import type { ApiClient } from "@maple/identity";
import type { ReactNode } from "react";
import { TeamClientContext } from "./context.js";

/** Gives the team hooks the API client for the current session. Create it inside a `QueryClientProvider`. */
export function TeamProvider({ client, children }: { client: ApiClient; children: ReactNode }) {
  return <TeamClientContext.Provider value={client}>{children}</TeamClientContext.Provider>;
}
