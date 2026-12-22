import { LocalDurableTestRunner } from "@aws/durable-execution-sdk-js-testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createReactorHandler } from "../../src/adapters/aws-durable/handlers/reactor.js";
import { createMemoryHouseholdAccess } from "../../src/household/memory.js";
import { createMemoryInstanceStore } from "../../src/instances/memory-store.js";
import { createMemoryRecorder } from "../../src/records/memory-recorder.js";
import { reactorExecutionName } from "../../src/run/execution-name.js";
import type { ReactorInput } from "../../src/run/types.js";
import { countingActions, registriesWith } from "../counting-actions.js";
import { NOTES, reactorInputFor } from "../fixtures.js";
import type { ScenarioHarness } from "../scenarios/harness.js";
import { defineScenarios } from "../scenarios/scenarios.js";

beforeAll(() => LocalDurableTestRunner.setupTestEnvironment({ skipTime: true }));
afterAll(() => LocalDurableTestRunner.teardownTestEnvironment());

const instances = createMemoryInstanceStore();
const recorder = createMemoryRecorder();

function runnerFor(registries = countingActions().registries) {
  return new LocalDurableTestRunner<ReactorInput>({
    handlerFunction: createReactorHandler(async () => ({ instances, registries, recorder, household: () => createMemoryHouseholdAccess() })),
  });
}

async function instanceIdFor(name: string): Promise<string | undefined> {
  return (await instances.list()).find((row) => row.executionName === name)?.id;
}

const harness: ScenarioHarness = {
  name: "local runner",
  async startReactor(input) {
    const execution = await runnerFor().run({ payload: input });
    const name = reactorExecutionName(input.definition.id, input.event.id);
    const status = execution.getStatus() === "SUCCEEDED" ? "SUCCEEDED" : "FAILED";
    const instanceId = await instanceIdFor(name);
    return {
      executionName: name,
      status,
      error: status === "FAILED" ? execution.getError().errorMessage : undefined,
      instanceId,
      records: recorder.events.filter((event) => event.subject === instanceId),
    };
  },
  async getSnapshot(instanceId) {
    return instances.get(instanceId);
  },
  async interruptAndResume(input) {
    const counting = countingActions();
    const runner = runnerFor(counting.registries);
    const execution = runner.run({ payload: input });
    await runner.getOperation("action-0-logNote").waitForData();
    await runner.pauseExecution();
    await runner.resumeExecution();
    await execution;
    const name = reactorExecutionName(input.definition.id, input.event.id);
    const row = (await instances.list()).find((r) => r.executionName === name);
    return { status: row?.status ?? "missing", logNoteCalls: counting.calls.logNote ?? 0 };
  },
};

describe("scenarios on the AWS SDK's local runner", () => {
  defineScenarios(harness);

  it("a redelivered run reuses its instance and repeats no actions", async () => {
    const counting = countingActions();
    const input = reactorInputFor(NOTES);
    await runnerFor(counting.registries).run({ payload: input });
    const second = await runnerFor(counting.registries).run({ payload: input });
    expect(second.getStatus()).toBe("SUCCEEDED");
    expect(counting.calls.logNote).toBe(2);
    const name = reactorExecutionName(input.definition.id, input.event.id);
    expect((await instances.list()).filter((row) => row.executionName === name)).toHaveLength(1);
  });

  it("waits at least one second for a wait under a second", async () => {
    const input = reactorInputFor({
      ...NOTES,
      config: { ...NOTES.config, actions: [{ order: 0, action: { type: "wait", durationMs: 500 } }] },
    });
    const runner = runnerFor();
    const execution = await runner.run({ payload: input });
    expect(execution.getStatus()).toBe("SUCCEEDED");
    expect(runner.getOperation("wait-0").getWaitDetails()?.waitSeconds).toBe(1);
  });

  it("fails with the action's own message, not its cause's", async () => {
    const registries = registriesWith({
      logNote: async () => {
        throw new Error("This automation can't post in that room", { cause: new Error("Chat refused: not-joined") });
      },
    });
    const execution = await runnerFor(registries).run({ payload: reactorInputFor(NOTES) });
    expect(execution.getError().errorMessage).toBe("Action 0 (logNote) failed: This automation can't post in that room");
  });

  it("records a store's error in the run log by the action's fixed words only", async () => {
    const fixed = "The mailbox's token couldn't be read.";
    const registries = registriesWith({
      logNote: async () => {
        const fault = new Error("User is not authorized to perform ssm:GetParameter on arn:aws:ssm:us-east-2:000000000000:parameter/maple/mail");
        throw new Error(fixed, { cause: fault });
      },
    });
    const before = recorder.events.length;
    const execution = await runnerFor(registries).run({ payload: reactorInputFor(NOTES) });
    expect(execution.getError().errorMessage).toBe(`Action 0 (logNote) failed: ${fixed}`);
    const logged = recorder.events.slice(before);
    expect(logged.map((event) => (event.data as { error?: string | null }).error).filter(Boolean)).toEqual([fixed, `Action 0 (logNote) failed: ${fixed}`]);
    expect(JSON.stringify(logged)).not.toContain("arn:aws");
  });
});
