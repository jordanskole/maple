import type { ApiClient } from "@maple/identity";
import { createContext, useContext } from "react";

export const CalendarClientContext = createContext<ApiClient | null>(null);

export function useCalendarClient(): ApiClient {
  const client = useContext(CalendarClientContext);
  if (!client) throw new Error("Calendar hooks must be used inside <CalendarProvider>.");
  return client;
}
