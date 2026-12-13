import { useCallback, useRef, useState } from "react";
import { readError } from "~/lib/readError";

/** One thing a person asked for at a time: whether it is under way, and why the last try failed, in words. */
export function useAttempt(): { busy: boolean; error: string | null; attempt: (run: () => Promise<void>) => Promise<void> } {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // A second press can come before the first has rendered.
  const isBusy = useRef(false);
  const attempt = useCallback(async (run: () => Promise<void>) => {
    if (isBusy.current) return;
    isBusy.current = true;
    setBusy(true);
    try {
      await run();
      setError(null);
    } catch (failure) {
      setError(readError(failure).message);
    } finally {
      isBusy.current = false;
      setBusy(false);
    }
  }, []);
  return { busy, error, attempt };
}
