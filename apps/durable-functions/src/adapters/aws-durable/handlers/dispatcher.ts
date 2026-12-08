import { LambdaClient } from "@aws-sdk/client-lambda";
import { withDurableExecution, type DurableContext } from "@aws/durable-execution-sdk-js";
import { runDispatcher } from "../../../dispatcher.js";
import type { DispatcherInput, RunControl } from "../../../run/types.js";
import { ENV, loadInstanceStore, requireEnv } from "../config.js";
import { LambdaRunControl } from "../run-control.js";
import { toRunContext } from "../run-context.js";

/** The per-household dispatcher as a Lambda durable function. */
export function createDispatcherHandler(deps: () => Promise<{ control: Pick<RunControl, "start"> }>) {
  return withDurableExecution(async (input: DispatcherInput, ctx: DurableContext) => {
    const { control } = await deps();
    return runDispatcher(toRunContext(ctx), input, { control });
  });
}

let control: Promise<{ control: RunControl }> | undefined;

export const handler = createDispatcherHandler(() => {
  control ??= loadInstanceStore().then((instances) => ({
    control: new LambdaRunControl({ lambda: new LambdaClient({}), reactorFunction: requireEnv(ENV.reactorFunction), instances }),
  }));
  return control;
});
