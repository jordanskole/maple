import type { ApiClient } from "@maple/identity";
import { createContext, useContext } from "react";

export const ConnectedAppsClientContext = createContext<ApiClient | null>(null);

export function useConnectedAppsClient(): ApiClient {
  const client = useContext(ConnectedAppsClientContext);
  if (!client) throw new Error("Connected apps hooks must be used inside <ConnectedAppsProvider>.");
  return client;
}
