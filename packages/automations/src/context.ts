import type { ApiClient } from "@maple/identity";
import { createContext, useContext } from "react";

export const AutomationsClientContext = createContext<ApiClient | null>(null);

export function useAutomationsClient(): ApiClient {
  const client = useContext(AutomationsClientContext);
  if (!client) throw new Error("Automations hooks must be used inside <AutomationsProvider>.");
  return client;
}
