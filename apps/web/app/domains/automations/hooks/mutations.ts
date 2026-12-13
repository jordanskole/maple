import type { AutomationDetail, SaveAutomationRequest } from "@maple/schema";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { mayHaveWorked, readError } from "~/lib/readError";
import { toaster } from "~/lib/toaster";
import { useAutomationsApi } from "./automationsContext";
import { automationKey, AUTOMATIONS_KEY } from "./queries";

/**
 * A change to automations. `send` ignores a second click while the first is on its way (`isPending` alone is a render
 * late), and until `onSuccess` has finished. A failure is shown as a toast, and everything is refetched either way.
 * With `onUnclear`, a failure after which the change may have been made goes there instead.
 */
function useChange<V, R>(
  title: string,
  change: (variables: V) => Promise<R>,
  onSuccess?: (result: R) => unknown,
  onUnclear?: (message: string) => void,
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
      const { message } = readError(error);
      if (onUnclear && mayHaveWorked(error)) return onUnclear(message ?? "Something went wrong.");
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
  return { send, isPending: mutation.isPending };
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
 * `maybeSaved` is set once a save failed but may have worked all the same. The page has to show it, because saving again
 * could make a second automation. It stays set when a later try is refused: the first may still have been saved.
 */
export function useSaveAutomation(onSaved: (automation: AutomationDetail) => Promise<void>) {
  const api = useAutomationsApi();
  const [maybeSaved, setMaybeSaved] = useState<{ message: string } | null>(null);
  const { send, isPending } = useChange(
    "Couldn't save the automation",
    (request: SaveAutomationRequest) => api.save(request),
    ({ automation, switchOnError }) => {
      if (switchOnError) toaster.create({ type: "warning", title: automation.name, description: switchOnError });
      // Waits for the page to open: until then a second click would save a second automation.
      return onSaved(automation).catch(() => {
        toaster.create({ type: "warning", title: automation.name, description: "Saved, but its page didn't open. You'll find it under Automations." });
      });
    },
    (message) => setMaybeSaved({ message }),
  );
  return { send, isPending, maybeSaved };
}
