import {
  DurableExecutionAlreadyStartedException,
  InvokeCommand,
  LambdaClient,
  ListDurableExecutionsByFunctionCommand,
} from "@aws-sdk/client-lambda";
import { mockClient } from "aws-sdk-client-mock";
import { beforeEach, describe, expect, it } from "vitest";
import { NOTES, reactorInputFor } from "../../../test/fixtures.js";
import { createMemoryInstanceStore } from "../../instances/memory-store.js";
import { LambdaRunControl } from "./run-control.js";

const lambda = mockClient(LambdaClient);
const control = () =>
  new LambdaRunControl({ lambda: new LambdaClient({}), reactorFunction: "maple-reactor", instances: createMemoryInstanceStore() });

beforeEach(() => lambda.reset());

describe("LambdaRunControl.start", () => {
  it("invokes the live alias asynchronously with the execution name", async () => {
    lambda.on(ListDurableExecutionsByFunctionCommand).resolves({ DurableExecutions: [] });
    lambda.on(InvokeCommand).resolves({ StatusCode: 202 });
    const input = reactorInputFor(NOTES);
    expect(await control().start("reactor-abc", input)).toEqual({ started: true });
    const sent = lambda.commandCalls(InvokeCommand)[0]!.args[0].input;
    expect(sent).toMatchObject({
      FunctionName: "maple-reactor",
      Qualifier: "live",
      InvocationType: "Event",
      DurableExecutionName: "reactor-abc",
    });
    expect(JSON.parse(new TextDecoder().decode(sent.Payload as Uint8Array))).toEqual(input);
  });

  it("looks the name up across all versions (Lambda rejects a name filter with a qualifier)", async () => {
    lambda.on(ListDurableExecutionsByFunctionCommand).resolves({ DurableExecutions: [] });
    lambda.on(InvokeCommand).resolves({ StatusCode: 202 });
    await control().start("reactor-abc", reactorInputFor(NOTES));
    const lookup = lambda.commandCalls(ListDurableExecutionsByFunctionCommand)[0]!.args[0].input;
    expect(lookup).toEqual({ FunctionName: "maple-reactor", DurableExecutionName: "reactor-abc" });
  });

  it("does not invoke when an execution with the name exists", async () => {
    lambda.on(ListDurableExecutionsByFunctionCommand).resolves({
      DurableExecutions: [
        { DurableExecutionArn: "arn", DurableExecutionName: "reactor-abc", FunctionArn: "f", Status: "SUCCEEDED", StartTimestamp: new Date() },
      ],
    });
    expect(await control().start("reactor-abc", reactorInputFor(NOTES))).toEqual({ started: false });
    expect(lambda.commandCalls(InvokeCommand)).toHaveLength(0);
  });

  it("reports started: false when Lambda says the name was already started", async () => {
    lambda.on(ListDurableExecutionsByFunctionCommand).resolves({ DurableExecutions: [] });
    lambda.on(InvokeCommand).rejects(new DurableExecutionAlreadyStartedException({ message: "exists", $metadata: {} }));
    expect(await control().start("reactor-abc", reactorInputFor(NOTES))).toEqual({ started: false });
  });

  it("rethrows any other error", async () => {
    lambda.on(ListDurableExecutionsByFunctionCommand).resolves({ DurableExecutions: [] });
    lambda.on(InvokeCommand).rejects(new Error("AccessDenied"));
    await expect(control().start("reactor-abc", reactorInputFor(NOTES))).rejects.toThrow("AccessDenied");
  });
});

describe("LambdaRunControl.list", () => {
  const started = new Date("2026-12-08T10:00:00Z");
  const execution = (name: string, status: "RUNNING" | "PAUSED") => ({
    DurableExecutionArn: name,
    DurableExecutionName: name,
    FunctionArn: "f",
    Status: status,
    StartTimestamp: started,
  });

  it("asks for one status per call (Lambda allows only one) and follows pages", async () => {
    lambda.on(ListDurableExecutionsByFunctionCommand).resolves({ DurableExecutions: [] });
    lambda
      .on(ListDurableExecutionsByFunctionCommand, { Statuses: ["RUNNING"] })
      .resolvesOnce({ DurableExecutions: [execution("r1", "RUNNING")], NextMarker: "m1" })
      .resolvesOnce({ DurableExecutions: [execution("r2", "RUNNING")] });
    lambda.on(ListDurableExecutionsByFunctionCommand, { Statuses: ["PAUSED"] }).resolves({ DurableExecutions: [execution("r3", "PAUSED")] });

    const runs = await control().list({ status: "running" });

    expect(runs.map((run) => run.executionName)).toEqual(["r1", "r2", "r3"]);
    expect(runs.every((run) => run.status === "running" && run.startedAt === started.toISOString())).toBe(true);
    const inputs = lambda.commandCalls(ListDurableExecutionsByFunctionCommand).map((call) => call.args[0].input);
    expect(inputs.every((input) => input.FunctionName === "maple-reactor" && input.Statuses?.length === 1)).toBe(true);
    expect(inputs.map((input) => input.Statuses![0])).toEqual(["RUNNING", "RUNNING", "PAUSING", "PAUSED"]);
    expect(inputs[1]!.Marker).toBe("m1");
  });

  it("lists every status when no filter is given, in one call series", async () => {
    lambda.on(ListDurableExecutionsByFunctionCommand).resolves({ DurableExecutions: [execution("r1", "RUNNING")] });
    expect(await control().list()).toHaveLength(1);
    expect(lambda.commandCalls(ListDurableExecutionsByFunctionCommand)[0]!.args[0].input.Statuses).toBeUndefined();
  });
});
