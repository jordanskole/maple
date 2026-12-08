import { LambdaClient } from "@aws-sdk/client-lambda";
import { withDurableExecution, type DurableContext } from "@aws/durable-execution-sdk-js";
import { runDispatcher } from "../../../dispatcher.js";
import type { DispatcherInput, RunControl } from "../../../run/types.js";
import { cacheUntilRejected, ENV, loadInstanceStore, requireEnv } from "../config.js";
import { LambdaRunControl } from "../run-control.js";
import { toRunContext } from "../run-context.js";

/** The per-household dispatcher as a Lambda durable function. */
export function createDispatcherHandler(deps: () => Promise<{ control: Pick<RunControl, "start"> }>) {
  return withDurableExecution(async (input: DispatcherInput, ctx: DurableContext) => {
    const { control } = await deps();
    return runDispatcher(toRunContext(ctx), input, { control });
  });
}

export const handler = createDispatcherHandler(
  cacheUntilRejected(async (): Promise<{ control: RunControl }> => ({
    control: new LambdaRunControl({
      lambda: new LambdaClient({}),
      reactorFunction: requireEnv(ENV.reactorFunction),
      instances: await loadInstanceStore(),
    }),
  })),
);
