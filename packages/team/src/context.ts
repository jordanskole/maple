import type { ApiClient } from "@maple/identity";
import { createContext, useContext } from "react";

export const TeamClientContext = createContext<ApiClient | null>(null);

export function useTeamClient(): ApiClient {
  const client = useContext(TeamClientContext);
  if (!client) throw new Error("Team hooks must be used inside <TeamProvider>.");
  return client;
}
