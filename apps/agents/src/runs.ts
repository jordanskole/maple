import { randomUUID } from "node:crypto";
import type { FinalRunEvent, RunEvent } from "@maple/schema";
import { MaxTokensError, type AgentStreamEvent } from "@strands-agents/sdk";
import { createEventMapper, errorFinalEvent, toFinalEvent, tokenLimitFinalEvent } from "./publicEvents.js";

const BUFFER_SIZE = 500; // most recent events kept for replay
const GRACE_MS = 30_000; // cancel when nobody has listened for this long
const DEFAULT_TTL_MS = 300_000; // forget the run this long after it ends
const DEFAULT_MAX_OPEN_RUNS = 4; // unfinished runs at once; each holds a model call
const DEFAULT_RUN_TIMEOUT_MS = 120_000; // wall-clock limit per run, subscriber or not
const CANCEL_GRACE_MS = 5_000; // after a timeout cancel, how long the stream gets to stop on its own

/** Thrown by `RunRegistry.start` when `maxOpenRuns` runs are still unfinished. */
export class TooManyRunsError extends Error {
  constructor(maxOpenRuns: number) {
    super(`Too many open runs (max ${maxOpenRuns})`);
    this.name = "TooManyRunsError";
  }
}

export type Envelope = RunEvent & { id: number };
type Listener = (event: Envelope) => void;

/**
 * Keeps what a run said. `streamed` is the text as the reader saw it, redactions applied.
 * `runId` is the id the browser got when it started the run. Returns the saved message's id,
 * or null when there was nothing to save.
 */
export type SaveAnswer = (final: FinalRunEvent, streamed: string, runId: string) => Promise<string | null>;

/** One agent run, decoupled from any single HTTP request so a browser can reconnect to it. */
export class AgentRun {
  readonly id = randomUUID();
  private readonly buffer: Envelope[] = [];
  private readonly listeners = new Set<Listener>();
  private readonly controller = new AbortController();
  private nextId = 1;
  private graceTimer: NodeJS.Timeout | undefined;
  private ended = false;

  /** `keepGoing`: the answer is saved, so it is wanted even with nobody listening. */
  constructor(private readonly keepGoing = false) {
    this.startGraceTimer();
  }

  get signal(): AbortSignal {
    return this.controller.signal;
  }

  get finished(): boolean {
    return this.ended;
  }

  push(event: RunEvent): void {
    const envelope: Envelope = { id: this.nextId++, ...event };
    this.buffer.push(envelope);
    if (this.buffer.length > BUFFER_SIZE) this.buffer.shift();
    if (envelope.type === "final") {
      this.ended = true;
      clearTimeout(this.graceTimer);
    }
    for (const listener of this.listeners) {
      try {
        listener(envelope);
      } catch (error) {
        console.error(`run_id=${this.id} | run subscriber failed`, error);
      }
    }
  }

  /** Replays buffered events newer than `after`, then delivers live events. */
  subscribe(after: number, listener: Listener): () => void {
    clearTimeout(this.graceTimer);
    for (const event of this.buffer) {
      if (event.id <= after) continue;
      try {
        listener(event);
      } catch (error) {
        console.error(`run_id=${this.id} | run subscriber failed`, error);
      }
    }
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
      if (this.listeners.size === 0 && !this.ended) this.startGraceTimer();
    };
  }

  cancel(): void {
    this.controller.abort();
  }

  private startGraceTimer(): void {
    clearTimeout(this.graceTimer);
    if (this.keepGoing) return;
    this.graceTimer = setTimeout(() => {
      console.warn(`run_id=${this.id} | agent run cancelled: no subscriber`);
      this.cancel();
    }, GRACE_MS);
    this.graceTimer.unref();
  }
}

export class RunRegistry {
  private readonly runs = new Map<string, AgentRun>();
  private readonly ttlMs: number;
  private readonly maxOpenRuns: number;
  private readonly runTimeoutMs: number;

  constructor(options: { ttlMs?: number; maxOpenRuns?: number; runTimeoutMs?: number } = {}) {
    this.ttlMs = options.ttlMs ?? DEFAULT_TTL_MS;
    this.maxOpenRuns = options.maxOpenRuns ?? DEFAULT_MAX_OPEN_RUNS;
    this.runTimeoutMs = options.runTimeoutMs ?? DEFAULT_RUN_TIMEOUT_MS;
  }

  /** Runs that have not sent their final event yet. Finished runs kept for replay don't count. */
  get openRuns(): number {
    let open = 0;
    for (const run of this.runs.values()) if (!run.finished) open++;
    return open;
  }

  /** True when `start` would throw `TooManyRunsError`. */
  get full(): boolean {
    return this.openRuns >= this.maxOpenRuns;
  }

  /** With a `save`, the run is not cancelled for having no listener, and its final names the saved message. */
  start(
    produce: (signal: AbortSignal) => AsyncIterable<AgentStreamEvent>,
    agentVersionId: string,
    save?: SaveAnswer,
  ): AgentRun {
    if (this.full) throw new TooManyRunsError(this.maxOpenRuns);
    const run = new AgentRun(save !== undefined);
    this.runs.set(run.id, run);
    void this.execute(run, produce, agentVersionId, save).finally(() => {
      setTimeout(() => this.runs.delete(run.id), this.ttlMs).unref();
    });
    return run;
  }

  get(id: string): AgentRun | undefined {
    return this.runs.get(id);
  }

  private async execute(
    run: AgentRun,
    produce: (signal: AbortSignal) => AsyncIterable<AgentStreamEvent>,
    agentVersionId: string,
    save: SaveAnswer | undefined,
  ): Promise<void> {
    const toPublicEvent = createEventMapper();
    let final = errorFinalEvent(agentVersionId);
    let streamed = "";

    // Past the deadline the run is cancelled like any other cancel. If the stream
    // ignores the abort (a hung model call), stop waiting for it after a short grace
    // so the run still ends and frees its slot.
    let abandon = () => {};
    const abandoned = new Promise<"abandoned">((resolve) => {
      abandon = () => resolve("abandoned");
    });
    let graceTimer: NodeJS.Timeout | undefined;
    const deadline = setTimeout(() => {
      console.warn(`run_id=${run.id} | agent run cancelled: over ${this.runTimeoutMs} ms`);
      run.cancel();
      graceTimer = setTimeout(abandon, CANCEL_GRACE_MS);
      graceTimer.unref();
    }, this.runTimeoutMs);
    deadline.unref();

    try {
      const iterator = produce(run.signal)[Symbol.asyncIterator]();
      for (;;) {
        const pending = iterator.next();
        pending.catch(() => {}); // an abandoned call may still reject later
        const next = await Promise.race([pending, abandoned]);
        if (next === "abandoned") {
          console.error(`run_id=${run.id} | agent run ignored cancel; abandoning it`);
          iterator.return?.().catch(() => {});
          final = errorFinalEvent(agentVersionId);
          break;
        }
        if (next.done) break;
        const event = next.value;
        if (event.type === "agentResultEvent") {
          final = toFinalEvent(event.result, agentVersionId);
          continue;
        }
        const publicEvent = toPublicEvent(event);
        if (!publicEvent) continue;
        if (publicEvent.type === "text") streamed += publicEvent.text;
        if (publicEvent.type === "redact") streamed = publicEvent.text; // as the screen does
        run.push(publicEvent);
      }
    } catch (error) {
      if (error instanceof MaxTokensError) {
        // Not the error itself: it holds the partial answer, and no message body is logged.
        console.warn(`run_id=${run.id} | agent run stopped at the model's token limit`);
        final = tokenLimitFinalEvent(agentVersionId);
      } else {
        // The full error stays in the server log for the operator; the browser only gets the bare error final.
        console.error(`run_id=${run.id} | agent run failed`, error);
        final = errorFinalEvent(agentVersionId);
      }
    } finally {
      clearTimeout(deadline);
      clearTimeout(graceTimer);
    }

    // The deadline is cleared by now: it limits the model, not the save.
    if (save) {
      try {
        const messageId = await save(final, streamed, run.id);
        if (messageId !== null) final = { ...final, messageId };
      } catch (error) {
        console.error(`run_id=${run.id} | saving the answer failed`, error);
        final = errorFinalEvent(agentVersionId);
      }
    }
    // Exactly one final event per run: on success, cancellation, timeout and error.
    run.push(final);
  }
}
