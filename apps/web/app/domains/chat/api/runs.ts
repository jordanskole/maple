import {
  RunEventSchema,
  StartRunResponseSchema,
  type RunEvent,
  type StartRunRequest,
} from "@maple/schema";

/** Starts an agent run and returns its id. */
export async function startRun(request: StartRunRequest): Promise<string> {
  const response = await fetch("/api/runs", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(request),
  });
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const message =
      typeof body === "object" && body !== null && "error" in body ? String(body.error) : `status ${response.status}`;
    throw new Error(`Starting the run failed: ${message}`);
  }
  return StartRunResponseSchema.parse(body).runId;
}

/**
 * Streams a run's events. The server closes the stream after `final`, which
 * EventSource would treat as a drop and reconnect, so this closes it itself.
 * Returns a function that closes the stream.
 */
export function streamRun(runId: string, onEvent: (event: RunEvent) => void): () => void {
  const source = new EventSource(`/api/runs/${encodeURIComponent(runId)}/events`);
  let finished = false;
  source.onmessage = (message: MessageEvent<string>) => {
    let parsed;
    try {
      parsed = RunEventSchema.safeParse(JSON.parse(message.data));
    } catch {
      return;
    }
    if (!parsed.success) return;
    if (parsed.data.type === "final") {
      finished = true;
      source.close();
    }
    onEvent(parsed.data);
  };
  source.onerror = () => {
    if (finished) {
      source.close();
    } else if (source.readyState === EventSource.CLOSED) {
      // The browser gave up reconnecting, so no `final` will ever arrive.
      finished = true;
      onEvent({ v: 1, type: "final", status: "error", text: "" });
    }
  };
  return () => source.close();
}
