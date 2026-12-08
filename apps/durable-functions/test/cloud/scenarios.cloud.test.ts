import { CloudDurableTestRunner, InvocationType } from "@aws/durable-execution-sdk-js-testing";
import {
  GetDurableExecutionHistoryCommand,
  LambdaClient,
  ListDurableExecutionsByFunctionCommand,
  StopDurableExecutionCommand,
} from "@aws-sdk/client-lambda";
import { createPrismaClient } from "@maple/prisma";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { LambdaRunControl, LIVE_ALIAS } from "../../src/adapters/aws-durable/run-control.js";
import { createPrismaInstanceStore } from "../../src/instances/prisma-store.js";
import { reactorExecutionName } from "../../src/run/execution-name.js";
import { REGION } from "../../scripts/env.js";
import { stackOutputs } from "../../scripts/stack-outputs.js";
import type { ScenarioHarness } from "../scenarios/harness.js";
import { defineScenarios } from "../scenarios/scenarios.js";

const lambda = new LambdaClient({ region: REGION });
const prisma = createPrismaClient(process.env.NEON_DATABASE_URL);
const instances = createPrismaInstanceStore(prisma);
const toStop: string[] = [];
let reactorFunction = "";
let control: LambdaRunControl;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitFor<T>(read: () => Promise<T | undefined>, timeoutMs = 120_000): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = await read();
    if (value !== undefined) return value;
    if (Date.now() > deadline) throw new Error("timed out");
    await sleep(2000);
  }
}

async function executionArn(name: string): Promise<string | undefined> {
  const page = await lambda.send(
    new ListDurableExecutionsByFunctionCommand({ FunctionName: reactorFunction, DurableExecutionName: name }),
  );
  return page.DurableExecutions?.[0]?.DurableExecutionArn;
}

async function instanceIdFor(name: string): Promise<string | undefined> {
  const row = await prisma.automationInstance.findFirst({ where: { executionName: name } });
  return row?.id;
}

beforeAll(async () => {
  reactorFunction = (await stackOutputs()).ReactorFunctionName;
  control = new LambdaRunControl({ lambda, reactorFunction, instances });
});

afterAll(async () => {
  for (const arn of toStop) await lambda.send(new StopDurableExecutionCommand({ DurableExecutionArn: arn })).catch(() => {});
  await prisma.$disconnect();
});

const harness: ScenarioHarness = {
  name: "deployed",
  async startReactor(input) {
    const runner = new CloudDurableTestRunner({
      functionName: `${reactorFunction}:${LIVE_ALIAS}`,
      client: lambda,
      // Durable functions with a timeout over 30 minutes can only be invoked asynchronously.
      config: { invocationType: InvocationType.Event },
    });
    const execution = await runner.run({ payload: input });
    const name = reactorExecutionName(input.definition.id, input.event.id);
    const status = execution.getStatus() === "SUCCEEDED" ? "SUCCEEDED" : "FAILED";
    return {
      executionName: name,
      status,
      error: status === "FAILED" ? execution.getError().errorMessage : undefined,
      instanceId: await instanceIdFor(name),
    };
  },
  async startTwice(input) {
    const name = reactorExecutionName(input.definition.id, input.event.id);
    const first = await control.start(name, input);
    await waitFor(() => executionArn(name));
    const second = await control.start(name, input);
    await waitFor(async () => ((await prisma.automationInstance.findFirst({ where: { executionName: name, status: "done" } })) ? true : undefined));
    const instanceCount = await prisma.automationInstance.count({ where: { executionName: name } });
    return { firstStarted: first.started, secondStarted: second.started, instanceCount };
  },
  async getSnapshot(instanceId) {
    return control.getSnapshot(instanceId);
  },
  async startWaitingAndList(input) {
    const name = reactorExecutionName(input.definition.id, input.event.id);
    await control.start(name, input);
    const arn = await waitFor(() => executionArn(name));
    toStop.push(arn);
    const instanceId = await waitFor(() => instanceIdFor(name));
    const running = await control.list({ status: "running" });
    const stored = await control.getSnapshot(instanceId);
    return { listed: running.some((run) => run.executionName === name), status: stored?.status ?? "missing" };
  },
};

describe("scenarios on the deployed reactor", () => {
  defineScenarios(harness, 300_000);

  it("reports the operation count of a two-action run", async () => {
    const { NOTES, reactorInputFor } = await import("../fixtures.js");
    const input = reactorInputFor(NOTES);
    const name = reactorExecutionName(input.definition.id, input.event.id);
    await control.start(name, input);
    await waitFor(async () => ((await prisma.automationInstance.findFirst({ where: { executionName: name, status: "done" } })) ? true : undefined));
    const arn = (await executionArn(name))!;
    const history = await lambda.send(new GetDurableExecutionHistoryCommand({ DurableExecutionArn: arn }));
    const operations = new Set((history.Events ?? []).map((event) => event.Id).filter(Boolean));
    console.log(`Operation count for "${NOTES.name}": ${operations.size} operations, ${history.Events?.length ?? 0} history events`);
    expect(operations.size).toBeGreaterThan(0);
  });
});
