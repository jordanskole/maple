import { withDurableExecution, type DurableContext } from "@aws/durable-execution-sdk-js";
import { runReactor, type ReactorDeps } from "../../../reactor.js";
import { reactorExecutionName } from "../../../run/execution-name.js";
import type { ReactorInput, ReactorResult } from "../../../run/types.js";
import { loadReactorDeps } from "../reactor-deps.js";
import { toRunContext } from "../run-context.js";

/** The reactor as a Lambda durable function. Dependencies are loaded per container. */
export function createReactorHandler(deps: () => Promise<Omit<ReactorDeps, "executionName">>) {
  return withDurableExecution(async (input: ReactorInput, ctx: DurableContext): Promise<ReactorResult> => {
    const executionName = reactorExecutionName(input.definition.id, input.event.id);
    return runReactor(toRunContext(ctx), input, { ...(await deps()), executionName });
  });
}

export const handler = createReactorHandler(loadReactorDeps);
