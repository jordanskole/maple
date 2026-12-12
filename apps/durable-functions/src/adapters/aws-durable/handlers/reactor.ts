import type { Registries } from "@maple/schema";
import { withDurableExecution, type DurableContext } from "@aws/durable-execution-sdk-js";
import type { InstanceStore } from "../../../instances/store.js";
import { runReactor } from "../../../reactor.js";
import { reactorExecutionName } from "../../../run/execution-name.js";
import type { ReactorInput, ReactorResult } from "../../../run/types.js";
import { loadReactorDeps } from "../config.js";
import { toRunContext } from "../run-context.js";

/** The reactor as a Lambda durable function. Dependencies are loaded per container. */
export function createReactorHandler(
  deps: () => Promise<{ instances: InstanceStore; registries: Registries }>,
) {
  return withDurableExecution(async (input: ReactorInput, ctx: DurableContext): Promise<ReactorResult> => {
    const { instances, registries } = await deps();
    const executionName = reactorExecutionName(input.definition.id, input.event.id);
    return runReactor(toRunContext(ctx), input, { instances, registries, executionName });
  });
}

export const handler = createReactorHandler(loadReactorDeps);
