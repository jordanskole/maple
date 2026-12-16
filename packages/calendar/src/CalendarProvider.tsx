import type { ApiClient } from "@maple/identity";
import type { ReactNode } from "react";
import { CalendarClientContext } from "./context.js";

/** Gives the calendar hooks the API client for the current session. Create it inside a `QueryClientProvider`. */
export function CalendarProvider({ client, children }: { client: ApiClient; children: ReactNode }) {
  return <CalendarClientContext.Provider value={client}>{children}</CalendarClientContext.Provider>;
}
