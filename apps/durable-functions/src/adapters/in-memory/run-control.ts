import type { Registries } from "@maple/schema";
import type { ActionHandlers } from "../../actions/handlers.js";
import type { InstanceStore } from "../../instances/store.js";
import { TEST_REGISTRIES } from "../../test-entries.js";
import { runReactor } from "../../reactor.js";
import type { ReactorInput, RunControl, RunStatus, RunSummary } from "../../run/types.js";
import type { InMemoryRunner, InMemoryRunStatus } from "./run-context.js";

const STATUS: Record<InMemoryRunStatus, RunStatus> = { RUNNING: "running", SUCCEEDED: "done", FAILED: "failed" };

/** RunControl over an InMemoryRunner: starts reactor runs in-process. */
export class InMemoryRunControl implements RunControl {
  private readonly startedAt = new Map<string, string>();

  constructor(
    private readonly deps: { runner: InMemoryRunner; instances: InstanceStore; actions: ActionHandlers; registries?: Registries },
  ) {}

  async start(executionName: string, input: ReactorInput, opts: { interruptAfterOps?: number } = {}) {
    if (this.deps.runner.has(executionName)) return { started: false };
    this.startedAt.set(executionName, new Date().toISOString());
    const { instances, actions } = this.deps;
    const registries = this.deps.registries ?? TEST_REGISTRIES;
    await this.deps.runner.run(executionName, (ctx) => runReactor(ctx, input, { instances, actions, registries, executionName }), opts);
    return { started: true };
  }

  async list(filter: { status?: RunStatus } = {}): Promise<RunSummary[]> {
    return this.deps.runner
      .list()
      .map((run) => ({ executionName: run.name, status: STATUS[run.status], startedAt: this.startedAt.get(run.name) ?? "" }))
      .filter((run) => !filter.status || run.status === filter.status);
  }

  async getSnapshot(instanceId: string) {
    return this.deps.instances.get(instanceId);
  }

  /** The instance id a run created, found by its execution name. */
  async instanceFor(executionName: string): Promise<string | undefined> {
    return (await this.deps.instances.list()).find((row) => row.executionName === executionName)?.id;
  }
}
