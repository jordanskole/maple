import {
  AppIdResponseSchema,
  ConnectedAppSchema,
  RegisterAppResponseSchema,
  type AppIdResponse,
  type ConnectedApp,
  type RegisterAppRequest,
  type RegisterAppResponse,
} from "@maple/schema";
import type { ApiClient } from "@maple/identity";
import { useMutation, useQueryClient, type UseMutationResult } from "@tanstack/react-query";
import { useConnectedAppsClient } from "./context.js";
import { CONNECTED_KEY, REGISTERED_KEY } from "./queries.js";

const appPath = (id: string) => `/v1/apps/${encodeURIComponent(id)}`;

/**
 * One mutation. It settles once the refetch of both lists has started, not finished, so a dialog isn't held open by a
 * slow list, and a failed refetch can't fail a mutation that worked. It refetches on failure too. Never retried, and no
 * optimistic update.
 *
 * `holdsSecret` is for a result that contains a client secret: it gets `gcTime: 0`, so the mutation leaves the cache as
 * soon as nothing is observing it (after `reset()` or unmount). Nothing here puts a result in a query or a key.
 */
function useAppMutation<V, R>(
  send: (client: ApiClient, variables: V) => Promise<R>,
  options: { holdsSecret?: boolean } = {},
): UseMutationResult<R, Error, V> {
  const client = useConnectedAppsClient();
  const queryClient = useQueryClient();
  return useMutation<R, Error, V>({
    mutationFn: (variables) => send(client, variables),
    retry: false,
    // By default a mutation made offline waits, and is sent when the connection returns, long after the person gave up.
    networkMode: "always",
    ...(options.holdsSecret ? { gcTime: 0 } : {}),
    onSettled: () => {
      // Started, not awaited. It does not reject, but make sure nothing here can fail the mutation.
      for (const queryKey of [REGISTERED_KEY, CONNECTED_KEY]) {
        void queryClient.invalidateQueries({ queryKey }).catch(() => {});
      }
    },
  });
}

export function useRegisterApp(): UseMutationResult<RegisterAppResponse, Error, RegisterAppRequest> {
  return useAppMutation<RegisterAppRequest, RegisterAppResponse>(
    (client, body) => client.request("POST", "/v1/apps", { schema: RegisterAppResponseSchema, body }),
    { holdsSecret: true },
  );
}

export function useRemoveApp(): UseMutationResult<AppIdResponse, Error, { id: string }> {
  return useAppMutation<{ id: string }, AppIdResponse>((client, { id }) =>
    client.request("DELETE", appPath(id), { schema: AppIdResponseSchema }),
  );
}

export function useAllowApp(): UseMutationResult<ConnectedApp, Error, { id: string }> {
  return useAppMutation<{ id: string }, ConnectedApp>((client, { id }) =>
    client.request("PUT", `${appPath(id)}/grant`, { schema: ConnectedAppSchema }),
  );
}

export function useDisconnectApp(): UseMutationResult<AppIdResponse, Error, { id: string }> {
  return useAppMutation<{ id: string }, AppIdResponse>((client, { id }) =>
    client.request("DELETE", `${appPath(id)}/grant`, { schema: AppIdResponseSchema }),
  );
}
