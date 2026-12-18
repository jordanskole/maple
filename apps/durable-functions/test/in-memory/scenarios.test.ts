import { describe } from "vitest";
import { InMemoryRunner } from "../../src/adapters/in-memory/run-context.js";
import { InMemoryRunControl } from "../../src/adapters/in-memory/run-control.js";
import { createMemoryHouseholdAccess } from "../../src/household/memory.js";
import { createMemoryInstanceStore } from "../../src/instances/memory-store.js";
import { createMemoryRecorder } from "../../src/records/memory-recorder.js";
import { reactorExecutionName } from "../../src/run/execution-name.js";
import { countingActions } from "../counting-actions.js";
import type { ScenarioHarness } from "../scenarios/harness.js";
import { defineScenarios } from "../scenarios/scenarios.js";

function setup(opts: { suspendWaitsFromMs?: number } = {}) {
  const runner = new InMemoryRunner({ suspendWaitsFromMs: opts.suspendWaitsFromMs });
  const instances = createMemoryInstanceStore();
  const counting = countingActions();
  const recorder = createMemoryRecorder();
  const control = new InMemoryRunControl({ runner, instances, registries: counting.registries, recorder, household: () => createMemoryHouseholdAccess() });
  return { runner, instances, control, recorder, calls: counting.calls };
}

const harness: ScenarioHarness = {
  name: "in-memory",
  shared: setup(),
  async startReactor(input) {
    const { runner, control, instances, recorder } = this.shared;
    const name = reactorExecutionName(input.definition.id, input.event.id);
    await control.start(name, input);
    const run = runner.get(name)!;
    const instance = (await instances.list()).find((row) => row.executionName === name);
    return { executionName: name, status: run.status as "SUCCEEDED" | "FAILED", error: run.error, instanceId: instance?.id, records: recorder.events.filter((event) => event.subject === instance?.id) };
  },
  async startTwice(input) {
    const { control, instances } = setup();
    const name = reactorExecutionName(input.definition.id, input.event.id);
    const first = await control.start(name, input);
    const second = await control.start(name, input);
    return { firstStarted: first.started, secondStarted: second.started, instanceCount: (await instances.list()).length };
  },
  async getSnapshot(instanceId) {
    return this.shared.instances.get(instanceId);
  },
  async startWaitingAndList(input) {
    const { control } = setup({ suspendWaitsFromMs: 60_000 });
    const name = reactorExecutionName(input.definition.id, input.event.id);
    await control.start(name, input);
    const running = await control.list({ status: "running" });
    const instanceId = (await control.instanceFor(name))!;
    const snapshot = await control.getSnapshot(instanceId);
    return { listed: running.some((run) => run.executionName === name), status: snapshot?.status ?? "missing" };
  },
  async interruptAndResume(input) {
    const { runner, control, calls, instances } = setup();
    const name = reactorExecutionName(input.definition.id, input.event.id);
    // Interrupt after the first action's step has been saved.
    await control.start(name, input, { interruptAfterOps: 7 });
    await runner.resume(name);
    const row = (await instances.list()).find((r) => r.executionName === name)!;
    return { status: row.status, logNoteCalls: calls.logNote ?? 0 };
  },
} as ScenarioHarness & { shared: ReturnType<typeof setup> };

describe("scenarios on the in-memory adapter", () => {
  defineScenarios(harness);
});
