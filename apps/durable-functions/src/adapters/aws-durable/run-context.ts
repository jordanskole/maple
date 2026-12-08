import { createRetryStrategy, type DurableContext, type StepConfig } from "@aws/durable-execution-sdk-js";
import type { RunContext } from "../../run/types.js";

/** Three attempts with short backoff, so a failing action fails its run within a minute. */
export const DEFAULT_RETRY_STRATEGY = createRetryStrategy({
  maxAttempts: 3,
  initialDelay: { seconds: 2 },
  maxDelay: { seconds: 10 },
  backoffRate: 2,
});

/** Our RunContext on a Lambda durable context. Durable waits are whole seconds, at least one. */
export function toRunContext(
  ctx: DurableContext,
  opts: { retryStrategy?: StepConfig<unknown>["retryStrategy"] } = {},
): RunContext {
  const retryStrategy = opts.retryStrategy ?? DEFAULT_RETRY_STRATEGY;
  return {
    runId: ctx.executionContext.durableExecutionArn,
    step: (name, fn) => ctx.step(name, fn, { retryStrategy }),
    wait: (name, durationMs) => ctx.wait(name, { seconds: Math.max(1, Math.ceil(durationMs / 1000)) }),
  };
}
