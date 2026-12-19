import {
  AppListResponseSchema,
  AppRequestResponseSchema,
  ConnectedAppsResponseSchema,
  type AppListResponse,
  type AppRequestResponse,
  type ConnectedAppsResponse,
} from "@maple/schema";
import { useQuery, useQueryClient, type QueryClient, type UseQueryResult } from "@tanstack/react-query";
import { useConnectedAppsClient } from "./context.js";

export const REGISTERED_KEY = ["apps", "registered"] as const;
export const CONNECTED_KEY = ["apps", "connected"] as const;

/** The API answered, with an error. It isn't asked again by itself: the screen says what it said, and offers Retry where that can help. Matched by name: this package imports only types from the client's. */
const isRefusal = (error: Error) => error.name === "ApiRequestError";

/**
 * Try even when the browser says it is offline, so being offline is an error with a Retry, not an endless wait. That
 * turns `refetchOnReconnect` off by default, so it is set again.
 */
const CONNECTION = { networkMode: "always", refetchOnReconnect: true } as const;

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

/** The household's registered apps. Parents only: pass `enabled: false` for anyone else, and nothing is sent. */
export function useRegisteredApps({ enabled }: { enabled: boolean }): UseQueryResult<AppListResponse> {
  const client = useConnectedAppsClient();
  const queryClient = useQueryClient();
  return useQuery({
    ...CONNECTION,
    enabled,
    queryKey: REGISTERED_KEY,
    queryFn: () => client.request("GET", "/v1/apps", { schema: AppListResponseSchema }),
    retry: retryPolicy(queryClient),
  });
}

/** The apps the signed-in person has allowed. */
export function useConnectedApps(): UseQueryResult<ConnectedAppsResponse> {
  const client = useConnectedAppsClient();
  const queryClient = useQueryClient();
  return useQuery({
    ...CONNECTION,
    queryKey: CONNECTED_KEY,
    queryFn: () => client.request("GET", "/v1/apps/connected", { schema: ConnectedAppsResponseSchema }),
    retry: retryPolicy(queryClient),
  });
}

/**
 * What an app asks of this person, for the Allow page. Nothing is kept once no screen shows it (`gcTime: 0`), and the
 * entry is stale at once (`staleTime: 0`, whatever the app's default), so every mount, focus and reconnect asks again.
 * While a screen shows it, this is React Query's normal result: the last answer stays during a refetch (`isFetching`)
 * and after a refetch fails (`isError`). The screen must therefore show the error, not the data, when `isError`, and
 * disable Allow while `isFetching`.
 */
export function useAppRequest(input: { clientId: string; redirectUri: string }): UseQueryResult<AppRequestResponse> {
  const client = useConnectedAppsClient();
  const queryClient = useQueryClient();
  const { clientId, redirectUri } = input;
  return useQuery({
    ...CONNECTION,
    queryKey: ["apps", "request", clientId, redirectUri],
    queryFn: () =>
      client.request("GET", `/v1/apps/request?clientId=${encodeURIComponent(clientId)}&redirectUri=${encodeURIComponent(redirectUri)}`, {
        schema: AppRequestResponseSchema,
      }),
    gcTime: 0,
    staleTime: 0,
    retry: retryPolicy(queryClient),
  });
}
