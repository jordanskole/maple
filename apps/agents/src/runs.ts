import { randomUUID } from "node:crypto";
import type { RunEvent } from "@maple/schema";
import type { AgentStreamEvent } from "@strands-agents/sdk";
import { createEventMapper, errorFinalEvent, toFinalEvent } from "./publicEvents.js";

const BUFFER_SIZE = 500; // most recent events kept for replay
const GRACE_MS = 30_000; // cancel when nobody has listened for this long
const DEFAULT_TTL_MS = 300_000; // forget the run this long after it ends
const DEFAULT_MAX_OPEN_RUNS = 4; // unfinished runs at once; each holds a model call

/** Thrown by `RunRegistry.start` when `maxOpenRuns` runs are still unfinished. */
export class TooManyRunsError extends Error {
  constructor(maxOpenRuns: number) {
    super(`Too many open runs (max ${maxOpenRuns})`);
    this.name = "TooManyRunsError";
  }
}

export type Envelope = RunEvent & { id: number };
type Listener = (event: Envelope) => void;

/** One agent run, decoupled from any single HTTP request so a browser can reconnect to it. */
export class AgentRun {
  readonly id = randomUUID();
  private readonly buffer: Envelope[] = [];
  private readonly listeners = new Set<Listener>();
  private readonly controller = new AbortController();
  private nextId = 1;
  private graceTimer: NodeJS.Timeout | undefined;
  private ended = false;

  constructor() {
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

  constructor(options: { ttlMs?: number; maxOpenRuns?: number } = {}) {
    this.ttlMs = options.ttlMs ?? DEFAULT_TTL_MS;
    this.maxOpenRuns = options.maxOpenRuns ?? DEFAULT_MAX_OPEN_RUNS;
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

  start(produce: (signal: AbortSignal) => AsyncIterable<AgentStreamEvent>, agentVersionId: string): AgentRun {
    if (this.full) throw new TooManyRunsError(this.maxOpenRuns);
    const run = new AgentRun();
    this.runs.set(run.id, run);
    void this.execute(run, produce, agentVersionId).finally(() => {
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
  ): Promise<void> {
    const toPublicEvent = createEventMapper();
    let final = errorFinalEvent(agentVersionId);
    try {
      for await (const event of produce(run.signal)) {
        if (event.type === "agentResultEvent") {
          final = toFinalEvent(event.result, agentVersionId);
          continue;
        }
        const publicEvent = toPublicEvent(event);
        if (publicEvent) run.push(publicEvent);
      }
    } catch (error) {
      // The full error stays in the server log for the operator; the browser only gets the bare error final.
      console.error(`run_id=${run.id} | agent run failed`, error);
      final = errorFinalEvent(agentVersionId);
    }
    // Exactly one final event per run: on success, cancellation and error.
    run.push(final);
  }
}
