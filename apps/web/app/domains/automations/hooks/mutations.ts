import type { AutomationDetail, SaveAutomationRequest } from "@maple/schema";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRef } from "react";
import { mayHaveWorked, readError } from "~/lib/readError";
import { toaster } from "~/lib/toaster";
import { useAutomationsApi } from "./automationsContext";
import { automationKey, AUTOMATIONS_KEY } from "./queries";

/**
 * A change to automations. `send` ignores a second click while the first is on its way (`isPending` alone is a render
 * late), and until `onSuccess` has finished. A failure is shown as a toast, unless the page shows it itself
 * (`shownOnPage`), and everything is refetched either way.
 */
function useChange<V, R>(
  title: string,
  change: (variables: V) => Promise<R>,
  onSuccess?: (result: R) => unknown,
  shownOnPage: (error: Error) => boolean = () => false,
) {
  const queryClient = useQueryClient();
  const busy = useRef(false);
  const mutation = useMutation({
    mutationFn: change,
    retry: false,
    // Offline, fail now rather than send it when the connection returns.
    networkMode: "always",
    onSuccess,
    onError: (error) => {
      if (shownOnPage(error)) return;
      const { message } = readError(error);
      if (message) toaster.create({ type: "error", title, description: message });
    },
    onSettled: () => {
      busy.current = false;
      void queryClient.invalidateQueries({ queryKey: AUTOMATIONS_KEY });
    },
  });
  const send = (variables: V) => {
    if (busy.current) return;
    busy.current = true;
    mutation.mutate(variables);
  };
  return { send, isPending: mutation.isPending, error: mutation.error };
}

export function useSetEnabled(id: string) {
  const api = useAutomationsApi();
  const queryClient = useQueryClient();
  return useChange(
    "Couldn't change the automation",
    (enabled: boolean) => api.setEnabled(id, enabled),
    (automation: AutomationDetail) => queryClient.setQueryData(automationKey(id), automation),
  );
}

export function useRunNow(id: string, onStarted: () => void) {
  const api = useAutomationsApi();
  return useChange("Couldn't run the automation", () => api.runNow(id), onStarted);
}

/**
 * `unsure` is the message of a failure after which the automation may have been saved all the same. The page has to show
 * it: saving again could make a second one.
 */
export function useSaveAutomation(onSaved: (automation: AutomationDetail) => Promise<void>) {
  const api = useAutomationsApi();
  const { send, isPending, error } = useChange(
    "Couldn't save the automation",
    (request: SaveAutomationRequest) => api.save(request),
    ({ automation, switchOnError }) => {
      if (switchOnError) toaster.create({ type: "warning", title: automation.name, description: switchOnError });
      // Waits for the page to open: until then a second click would save a second automation.
      return onSaved(automation).catch(() => {
        toaster.create({ type: "warning", title: automation.name, description: "Saved, but its page didn't open. You'll find it under Automations." });
      });
    },
    mayHaveWorked,
  );
  return { send, isPending, unsure: mayHaveWorked(error) ? readError(error).message : null };
}
