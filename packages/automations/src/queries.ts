import type { AutomationDetail, AutomationRun, AutomationSummary } from "@maple/schema";
import { useQuery, useQueryClient, type QueryClient, type UseQueryResult } from "@tanstack/react-query";
import { useCallback, useState } from "react";
import { automationsApi } from "./api.js";
import { useAutomationsClient } from "./context.js";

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

/**
 * Try even when the device says it is offline, so being offline is an error with a Retry, not an endless wait. That
 * turns `refetchOnReconnect` off by default, so it is set again.
 */
const CONNECTION = { networkMode: "always", refetchOnReconnect: true } as const;

/**
 * The API answered with an error body (a refusal won't change on its own). Matched by name: this package imports only
 * types from `@maple/identity`, which has a test that pins the name.
 */
const isRefusal = (error: Error) => error.name === "ApiRequestError";

/** A refusal is not retried; anything else follows the app's own default for queries. */
function retryPolicy(queryClient: QueryClient) {
  return (failureCount: number, error: Error): boolean => {
    if (isRefusal(error)) return false;
    const fallback = queryClient.getDefaultOptions().queries?.retry ?? 3;
    if (typeof fallback === "function") return fallback(failureCount, error);
    if (typeof fallback === "number") return failureCount < fallback;
    return fallback;
  };
}

/** The API calls for the session's client, and the shared query options. */
function useCommon() {
  const api = automationsApi(useAutomationsClient());
  const retry = retryPolicy(useQueryClient());
  return { api, options: { ...CONNECTION, retry } };
}

export function useAutomations(): UseQueryResult<AutomationSummary[]> {
  const { api, options } = useCommon();
  return useQuery({ ...options, queryKey: AUTOMATIONS_KEY, queryFn: api.list });
}

export function useAutomation(id: string): UseQueryResult<AutomationDetail> {
  const { api, options } = useCommon();
  return useQuery({ ...options, queryKey: automationKey(id), queryFn: () => api.get(id) });
}

/** How soon to look at the runs again; false when nothing is going on. */
export function refreshAfter(runs: AutomationRun[], watching: boolean): number | false {
  const running = runs.filter((run) => run.status === "running");
  if (watching || running.some((run) => Date.now() - Date.parse(run.startedAt) < LONG_RUN_MS)) return REFRESH_MS;
  return running.length > 0 && LONG_RUN_REFRESH_MS;
}

/** The automation's runs, kept fresh while one is in progress or, after `watch()`, about to be. */
export function useRuns(id: string): { runs: UseQueryResult<AutomationRun[]>; watch: () => void } {
  const { api, options } = useCommon();
  const [watchUntil, setWatchUntil] = useState(0);
  const runs = useQuery({
    ...options,
    queryKey: runsKey(id),
    queryFn: () => api.listRuns(id),
    refetchInterval: ({ state }) => refreshAfter(state.data ?? [], Date.now() < watchUntil),
  });
  const watch = useCallback(() => setWatchUntil(Date.now() + WATCH_MS), []);
  return { runs, watch };
}
