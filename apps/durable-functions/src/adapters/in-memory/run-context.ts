import { randomUUID } from "node:crypto";
import type { RunContext } from "../../run/types.js";

type Op = { name: string; result?: unknown; error?: string; pendingWaitMs?: number };

export type InMemoryRunStatus = "SUCCEEDED" | "FAILED" | "RUNNING";

export type InMemoryRun<T = unknown> = {
  status: InMemoryRunStatus;
  result?: T;
  error?: string;
  /** Names of the operations recorded so far, in order. */
  ops: string[];
};

type Record_<T> = InMemoryRun<T> & { id: string; log: Op[]; fn: (ctx: RunContext) => Promise<T> };

/** Returned instead of a result when an invocation ends without ending the run. */
const NEVER = new Promise<never>(() => {});

/**
 * Runs a reactor or dispatcher in-process the way a durable adapter does: each
 * invocation replays from the start, returning saved results for finished
 * operations. Steps retry up to `maxAttempts`. Waits shorter than
 * `suspendWaitsFromMs` finish at once; longer ones suspend the run until `resume`.
 */
export class InMemoryRunner {
  private readonly runs = new Map<string, Record_<unknown>>();
  private readonly maxAttempts: number;
  private readonly suspendWaitsFromMs: number;
  readonly waits: number[] = [];

  constructor(opts: { maxAttempts?: number; suspendWaitsFromMs?: number } = {}) {
    this.maxAttempts = opts.maxAttempts ?? 3;
    this.suspendWaitsFromMs = opts.suspendWaitsFromMs ?? Number.POSITIVE_INFINITY;
  }

  has(name: string): boolean {
    return this.runs.has(name);
  }

  get(name: string): InMemoryRun | undefined {
    const run = this.runs.get(name);
    return run && { status: run.status, result: run.result, error: run.error, ops: run.log.map((op) => op.name) };
  }

  list(): Array<{ name: string } & InMemoryRun> {
    return [...this.runs.keys()].map((name) => ({ name, ...this.get(name)! }));
  }

  /** Start a run. A name already used returns that run unchanged. */
  async run<T>(
    name: string,
    fn: (ctx: RunContext) => Promise<T>,
    opts: { interruptAfterOps?: number } = {},
  ): Promise<InMemoryRun<T>> {
    if (!this.runs.has(name)) {
      this.runs.set(name, { id: `${name}/${randomUUID()}`, status: "RUNNING", ops: [], log: [], fn: fn as Record_<unknown>["fn"] });
      await this.invoke(name, { interruptAfterOps: opts.interruptAfterOps });
    }
    return this.get(name) as InMemoryRun<T>;
  }

  /** Continue a suspended or interrupted run: pending waits count as elapsed. */
  async resume(name: string): Promise<InMemoryRun> {
    const run = this.runs.get(name);
    if (!run) throw new Error(`No run named ${name}`);
    for (const op of run.log) if (op.pendingWaitMs !== undefined) delete op.pendingWaitMs;
    await this.invoke(name, {});
    return this.get(name)!;
  }

  private async invoke(name: string, opts: { interruptAfterOps?: number }): Promise<void> {
    const run = this.runs.get(name)!;
    let position = 0;
    let newOps = 0;
    // Like the durable SDK, ending an invocation never throws through user code:
    // the pending operation simply never settles, and the invocation returns.
    let endInvocation!: () => void;
    const ended = new Promise<"ended">((resolve) => (endInvocation = () => resolve("ended")));
    const suspend = (): Promise<never> => {
      endInvocation();
      return NEVER;
    };
    /** Saves an operation; true when the invocation should end here (an interruption). */
    const record = (op: Op): boolean => {
      run.log.push(op);
      newOps += 1;
      return opts.interruptAfterOps !== undefined && newOps >= opts.interruptAfterOps;
    };
    const replay = (opName: string): Op | undefined => {
      const saved = run.log[position];
      if (!saved) return undefined;
      if (saved.name !== opName) throw new Error(`non-deterministic replay: expected ${saved.name}, got ${opName}`);
      return saved;
    };

    const ctx: RunContext = {
      runId: run.id,
      step: async <T>(opName: string, fn: () => Promise<T>): Promise<T> => {
        const saved = replay(opName);
        position += 1;
        if (saved) {
          if (saved.error !== undefined) throw new Error(saved.error);
          return saved.result as T;
        }
        let lastError: unknown;
        for (let attempt = 1; attempt <= this.maxAttempts; attempt += 1) {
          let result: T;
          try {
            result = JSON.parse(JSON.stringify((await fn()) ?? null)) as T;
          } catch (error) {
            lastError = error;
            continue;
          }
          if (record({ name: opName, result })) return suspend();
          return result;
        }
        const message = lastError instanceof Error ? lastError.message : String(lastError);
        if (record({ name: opName, error: message })) return suspend();
        throw new Error(message);
      },
      wait: async (opName: string, durationMs: number): Promise<void> => {
        const saved = replay(opName);
        position += 1;
        if (saved) {
          if (saved.pendingWaitMs !== undefined) return suspend();
          return;
        }
        this.waits.push(durationMs);
        const long = durationMs >= this.suspendWaitsFromMs;
        const interrupted = record(long ? { name: opName, pendingWaitMs: durationMs } : { name: opName });
        if (long || interrupted) return suspend();
      },
    };

    try {
      const outcome = await Promise.race([run.fn(ctx).then((result) => ({ result })), ended]);
      if (outcome === "ended") {
        run.status = "RUNNING";
        return;
      }
      run.result = outcome.result;
      run.status = "SUCCEEDED";
    } catch (error) {
      run.status = "FAILED";
      run.error = error instanceof Error ? error.message : String(error);
    }
  }
}
