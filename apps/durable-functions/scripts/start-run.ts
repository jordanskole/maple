import { LambdaClient } from "@aws-sdk/client-lambda";
import { startNamedExecution } from "../src/adapters/aws-durable/run-control.js";
import { reactorExecutionName } from "../src/run/execution-name.js";
import { reactorInputFor, TEST_AUTOMATIONS } from "../test/fixtures.js";
import { arg, REGION } from "./env.js";
import { stackOutputs } from "./stack-outputs.js";

/** Start one reactor run of a test automation on the deployed function. Usage: --automation "Test: one-hour wait" */
const name = arg("automation");
const automation = TEST_AUTOMATIONS.find((a) => a.name === name);
if (!automation) throw new Error(`--automation must be one of: ${TEST_AUTOMATIONS.map((a) => a.name).join(", ")}`);
const { ReactorFunctionName } = await stackOutputs();
const input = reactorInputFor(automation);
const executionName = reactorExecutionName(input.definition.id, input.event.id);
const result = await startNamedExecution(new LambdaClient({ region: REGION }), ReactorFunctionName, executionName, input);
console.log(`${result.started ? "Started" : "Already running"}: ${executionName} (${automation.name})`);
