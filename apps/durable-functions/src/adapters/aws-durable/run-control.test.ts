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
  it("filters by status and follows pages", async () => {
    const started = new Date("2026-12-08T10:00:00Z");
    lambda
      .on(ListDurableExecutionsByFunctionCommand)
      .resolvesOnce({
        DurableExecutions: [{ DurableExecutionArn: "a", DurableExecutionName: "r1", FunctionArn: "f", Status: "RUNNING", StartTimestamp: started }],
        NextMarker: "m1",
      })
      .resolvesOnce({
        DurableExecutions: [{ DurableExecutionArn: "b", DurableExecutionName: "r2", FunctionArn: "f", Status: "RUNNING", StartTimestamp: started }],
      });
    const runs = await control().list({ status: "running" });
    expect(runs).toEqual([
      { executionName: "r1", status: "running", startedAt: started.toISOString() },
      { executionName: "r2", status: "running", startedAt: started.toISOString() },
    ]);
    const calls = lambda.commandCalls(ListDurableExecutionsByFunctionCommand);
    expect(calls[0]!.args[0].input).toMatchObject({ FunctionName: "maple-reactor", Qualifier: "live", Statuses: ["RUNNING", "PAUSING", "PAUSED"] });
    expect(calls[1]!.args[0].input.Marker).toBe("m1");
  });
});
