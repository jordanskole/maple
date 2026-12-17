import type { AutomationDetail, SaveAutomationRequest, SaveAutomationResponse } from "@maple/schema";
import { useMutation, useQueryClient, type UseMutationOptions, type UseMutationResult } from "@tanstack/react-query";
import { automationsApi } from "./api.js";
import { useAutomationsClient } from "./context.js";
import { automationKey, AUTOMATIONS_KEY } from "./queries.js";

/** What a screen can add to a change. If `onSuccess` returns a promise, the change stays pending until it settles. */
export type MutationCallbacks<R, V> = Pick<UseMutationOptions<R, Error, V>, "onSuccess" | "onError">;

/**
 * One change to automations. Never retried and not optimistic. In `onSettled`, success or failure, it starts
 * refetching everything under `["automations"]` (a failed change may still have been made) without waiting for it.
 */
function useAutomationsMutation<V, R>(change: (variables: V) => Promise<R>, callbacks: MutationCallbacks<R, V>): UseMutationResult<R, Error, V> {
  const queryClient = useQueryClient();
  return useMutation<R, Error, V>({
    ...callbacks,
    mutationFn: change,
    retry: false,
    // By default a change made offline waits, and is sent when the connection returns, long after the person gave up.
    networkMode: "always",
    onSettled: () => void queryClient.invalidateQueries({ queryKey: AUTOMATIONS_KEY }).catch(() => {}),
  });
}

/** Switches an automation on or off. The answer is shown straight away, before the refetch. */
export function useSetEnabled(id: string, { onSuccess, onError }: MutationCallbacks<AutomationDetail, boolean> = {}) {
  const api = automationsApi(useAutomationsClient());
  const queryClient = useQueryClient();
  return useAutomationsMutation((enabled: boolean) => api.setEnabled(id, enabled), {
    onError,
    onSuccess: (automation, ...rest) => {
      queryClient.setQueryData(automationKey(id), automation);
      return onSuccess?.(automation, ...rest);
    },
  });
}

/** Starts a run now. It begins a moment later, so watch the runs (`useRuns(id).watch`) after this succeeds. */
export function useRunNow(id: string, callbacks: MutationCallbacks<void, void> = {}) {
  const api = automationsApi(useAutomationsClient());
  return useAutomationsMutation(() => api.runNow(id), callbacks);
}

/** Saves a new automation. Saving twice makes two: a screen must not send again while one is on its way. */
export function useSaveAutomation(callbacks: MutationCallbacks<SaveAutomationResponse, SaveAutomationRequest> = {}) {
  const api = automationsApi(useAutomationsClient());
  return useAutomationsMutation((request: SaveAutomationRequest) => api.save(request), callbacks);
}
