import { createContext, useContext } from "react";
import type { AutomationsApi } from "../api/client";

export const AutomationsContext = createContext<AutomationsApi | null>(null);

export function useAutomationsApi(): AutomationsApi {
  const api = useContext(AutomationsContext);
  if (!api) throw new Error("Automations hooks must be used inside <AutomationsProvider>");
  return api;
}
