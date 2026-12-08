import {
  DurableExecutionAlreadyStartedException,
  InvokeCommand,
  ListDurableExecutionsByFunctionCommand,
  type ExecutionStatus,
  type LambdaClient,
} from "@aws-sdk/client-lambda";
import type { InstanceStore } from "../../instances/store.js";
import type { ReactorInput, RunControl, RunStatus, RunSummary } from "../../run/types.js";

/** Every function is invoked through this alias, so a run stays on the version it started on. */
export const LIVE_ALIAS = "live";

const TO_LAMBDA: Record<RunStatus, ExecutionStatus[]> = {
  running: ["RUNNING", "PAUSING", "PAUSED"],
  done: ["SUCCEEDED"],
  failed: ["FAILED", "TIMED_OUT", "STOPPED"],
};

function fromLambda(status: ExecutionStatus | undefined): RunStatus {
  if (status === "SUCCEEDED") return "done";
  if (status && TO_LAMBDA.failed.includes(status)) return "failed";
  return "running";
}

/**
 * Starts a durable execution of `functionName:live` with a caller-chosen name.
 *
 * `started` is best effort, not a count to rely on. An asynchronous invoke of a
 * name that already exists returns 202 and the existing execution, with no
 * error (seen on the deployed function, 2026-12-08), so only the lookup before it
 * can report `false`, and a start racing it reports `true`. Nothing runs twice:
 * Lambda keeps one execution per name, and the reactor's instance claim stops any
 * second run before it acts.
 */
export async function startNamedExecution(
  lambda: LambdaClient,
  functionName: string,
  executionName: string,
  payload: unknown,
): Promise<{ started: boolean }> {
  // Lambda rejects a name filter combined with a qualifier, so this looks across every version.
  const existing = await lambda.send(
    new ListDurableExecutionsByFunctionCommand({ FunctionName: functionName, DurableExecutionName: executionName }),
  );
  if ((existing.DurableExecutions ?? []).length > 0) return { started: false };
  try {
    await lambda.send(
      new InvokeCommand({
        FunctionName: functionName,
        Qualifier: LIVE_ALIAS,
        InvocationType: "Event",
        DurableExecutionName: executionName,
        Payload: new TextEncoder().encode(JSON.stringify(payload)),
      }),
    );
    return { started: true };
  } catch (error) {
    // Raised for a synchronous invoke; kept in case Lambda starts raising it for asynchronous ones.
    if (error instanceof DurableExecutionAlreadyStartedException) return { started: false };
    throw error;
  }
}

/** RunControl on Lambda durable functions. Snapshots come from the AutomationInstance table. */
export class LambdaRunControl implements RunControl {
  constructor(private readonly deps: { lambda: LambdaClient; reactorFunction: string; instances: InstanceStore }) {}

  start(executionName: string, input: ReactorInput): Promise<{ started: boolean }> {
    return startNamedExecution(this.deps.lambda, this.deps.reactorFunction, executionName, input);
  }

  async list(filter: { status?: RunStatus } = {}): Promise<RunSummary[]> {
    // Lambda accepts at most one status per call, so ask once per Lambda status.
    const statuses: Array<ExecutionStatus | undefined> = filter.status ? TO_LAMBDA[filter.status] : [undefined];
    const runs: RunSummary[] = [];
    for (const status of statuses) runs.push(...(await this.listPages(status)));
    return runs;
  }

  private async listPages(status: ExecutionStatus | undefined): Promise<RunSummary[]> {
    const runs: RunSummary[] = [];
    let marker: string | undefined;
    do {
      // Lambda cannot filter executions by alias; list every version's runs.
      const page = await this.deps.lambda.send(
        new ListDurableExecutionsByFunctionCommand({
          FunctionName: this.deps.reactorFunction,
          Statuses: status ? [status] : undefined,
          Marker: marker,
        }),
      );
      for (const execution of page.DurableExecutions ?? []) {
        runs.push({
          executionName: execution.DurableExecutionName ?? "",
          status: fromLambda(execution.Status),
          startedAt: execution.StartTimestamp?.toISOString() ?? "",
        });
      }
      marker = page.NextMarker;
    } while (marker);
    return runs;
  }

  getSnapshot(instanceId: string) {
    return this.deps.instances.get(instanceId);
  }
}
