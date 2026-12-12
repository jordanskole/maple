import type { ApiClient } from "@maple/identity";
import { useMemo, type ReactNode } from "react";
import { automationsApi } from "../api/client";
import { AutomationsContext } from "../hooks/automationsContext";

/** Gives the automations hooks the API client for the current session. */
export default function AutomationsProvider({ client, children }: { client: ApiClient; children: ReactNode }) {
  const api = useMemo(() => automationsApi(client), [client]);
  return <AutomationsContext.Provider value={api}>{children}</AutomationsContext.Provider>;
}
