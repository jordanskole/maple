import { ApiRequestError } from "@maple/identity";
import type { AutomationRun } from "@maple/schema";
import { useQuery } from "@tanstack/react-query";
import { useCallback, useState } from "react";
import { useAutomationsApi } from "./automationsContext";

/** A change to any automation refetches everything under this. */
export const AUTOMATIONS_KEY = ["automations"] as const;
export const automationKey = (id: string) => [...AUTOMATIONS_KEY, id] as const;
const runsKey = (id: string) => [...automationKey(id), "runs"] as const;

const REFRESH_MS = 3000;
/** A run this old is waiting, or stuck: look less often. */
const LONG_RUN_MS = 10 * 60_000;
const LONG_RUN_REFRESH_MS = 30_000;
/** How long to look for a run after asking for one: it starts a moment later, as a separate job. */
const WATCH_MS = 15_000;

const COMMON = {
  // Being offline is an error with a Retry, not an endless wait; that turns refetching on reconnect off, so set it again.
  networkMode: "always",
  refetchOnReconnect: true,
  // A refusal won't change on its own.
  retry: (failures: number, error: Error) => !(error instanceof ApiRequestError) && failures < 3,
} as const;

export function useAutomations() {
  const api = useAutomationsApi();
  return useQuery({ ...COMMON, queryKey: AUTOMATIONS_KEY, queryFn: api.list });
}

export function useAutomation(id: string) {
  const api = useAutomationsApi();
  return useQuery({ ...COMMON, queryKey: automationKey(id), queryFn: () => api.get(id) });
}

/** How soon to look at the runs again; false when nothing is going on. */
function refreshAfter(runs: AutomationRun[], watching: boolean): number | false {
  const running = runs.filter((run) => run.status === "running");
  if (watching || running.some((run) => Date.now() - Date.parse(run.startedAt) < LONG_RUN_MS)) return REFRESH_MS;
  return running.length > 0 && LONG_RUN_REFRESH_MS;
}

/** The automation's runs, kept fresh while one is in progress or, after `watch()`, about to be. */
export function useRuns(id: string) {
  const api = useAutomationsApi();
  const [watchUntil, setWatchUntil] = useState(0);
  const runs = useQuery({
    ...COMMON,
    queryKey: runsKey(id),
    queryFn: () => api.listRuns(id),
    refetchInterval: ({ state }) => refreshAfter(state.data ?? [], Date.now() < watchUntil),
  });
  const watch = useCallback(() => setWatchUntil(Date.now() + WATCH_MS), []);
  return { runs, watch };
}
