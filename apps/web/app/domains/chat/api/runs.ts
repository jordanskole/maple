import { RunEventSchema, StartRunResponseSchema, type RunEvent, type StartAnswerRequest } from "@maple/schema";

/** As long as the API client waits. */
const START_LIMIT_MS = 35_000;

/** The runner said no, so there is no run. After any other failure there may be one. */
export class RunRefusedError extends Error {}

/** Asks an agent to answer a stored message, and returns the run's id. */
export async function startRun(request: StartAnswerRequest): Promise<string> {
  const response = await fetch("/api/runs", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(request),
    signal: AbortSignal.timeout(START_LIMIT_MS),
  });
  if (response.status >= 400 && response.status < 500) throw new RunRefusedError(`The run was refused (${response.status})`);
  if (!response.ok) throw new Error(`Starting the run failed (${response.status})`);
  return StartRunResponseSchema.parse(await response.json()).runId;
}

/**
 * Streams a run's events. The server closes the stream after `final`, which
 * EventSource would treat as a drop and reconnect, so this closes it itself.
 * `onLost` is called instead of a `final` when the browser gives up reconnecting.
 * Returns a function that closes the stream.
 */
export function streamRun(runId: string, onEvent: (event: RunEvent) => void, onLost: () => void): () => void {
  const source = new EventSource(`/api/runs/${encodeURIComponent(runId)}/events`);
  let finished = false;
  source.onmessage = (message: MessageEvent<string>) => {
    let event: RunEvent;
    try {
      event = RunEventSchema.parse(JSON.parse(message.data));
    } catch {
      return; // A newer runner may send kinds this page doesn't know.
    }
    if (event.type === "final") {
      finished = true;
      source.close();
    }
    onEvent(event);
  };
  source.onerror = () => {
    if (finished || source.readyState !== EventSource.CLOSED) return;
    finished = true;
    onLost();
  };
  return () => {
    finished = true;
    source.close();
  };
}
