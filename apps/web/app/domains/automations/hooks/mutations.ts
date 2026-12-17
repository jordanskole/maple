import {
  useRunNow as useRunNowRequest,
  useSaveAutomation as useSaveRequest,
  useSetEnabled as useSetEnabledRequest,
  type MutationCallbacks,
} from "@maple/automations";
import type { AutomationDetail, SaveAutomationRequest, SaveAutomationResponse } from "@maple/schema";
import type { UseMutationResult } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { mayHaveWorked, readError } from "~/lib/readError";
import { toaster } from "~/lib/toaster";

/**
 * How a screen makes a change to automations with one of `@maple/automations`' mutations: pass `callbacks` to the
 * mutation, then `guard` it. `send` ignores a second click while the first is on its way (`isPending` alone is a render
 * late), and until `onSuccess` has finished. A failure is shown as a toast. With `onUnclear`, a failure after which the
 * change may have been made goes there instead.
 */
function useChange<V, R>(title: string, onSuccess?: (result: R) => void | Promise<void>, onUnclear?: (message: string) => void) {
  const busy = useRef(false);
  const callbacks: MutationCallbacks<R, V> = {
    onSuccess: async (result) => {
      try {
        await onSuccess?.(result);
      } finally {
        busy.current = false;
      }
    },
    onError: (error) => {
      busy.current = false;
      const { message } = readError(error);
      if (onUnclear && mayHaveWorked(error)) return onUnclear(message ?? "Something went wrong.");
      if (message) toaster.create({ type: "error", title, description: message });
    },
  };
  const guard = (mutation: UseMutationResult<R, Error, V>) => ({
    send: (variables: V) => {
      if (busy.current) return;
      busy.current = true;
      mutation.mutate(variables);
    },
    isPending: mutation.isPending,
  });
  return { callbacks, guard };
}

export function useSetEnabled(id: string) {
  const { callbacks, guard } = useChange<boolean, AutomationDetail>("Couldn't change the automation");
  return guard(useSetEnabledRequest(id, callbacks));
}

export function useRunNow(id: string, onStarted: () => void) {
  const { callbacks, guard } = useChange<void, void>("Couldn't run the automation", onStarted);
  return guard(useRunNowRequest(id, callbacks));
}

/**
 * `maybeSaved` is set once a save failed but may have worked all the same. The page has to show it, because saving again
 * could make a second automation. It stays set when a later try is refused: the first may still have been saved.
 */
export function useSaveAutomation(onSaved: (automation: AutomationDetail) => Promise<void>) {
  const [maybeSaved, setMaybeSaved] = useState<{ message: string } | null>(null);
  const { callbacks, guard } = useChange<SaveAutomationRequest, SaveAutomationResponse>(
    "Couldn't save the automation",
    ({ automation, switchOnError }) => {
      if (switchOnError) toaster.create({ type: "warning", title: automation.name, description: switchOnError });
      // Waits for the page to open: until then a second click would save a second automation.
      return onSaved(automation).catch(() => {
        toaster.create({ type: "warning", title: automation.name, description: "Saved, but its page didn't open. You'll find it under Automations." });
      });
    },
    (message) => setMaybeSaved({ message }),
  );
  return { ...guard(useSaveRequest(callbacks)), maybeSaved };
}
