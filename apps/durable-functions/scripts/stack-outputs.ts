import { CloudFormationClient, DescribeStacksCommand } from "@aws-sdk/client-cloudformation";
import { REGION, STACK_NAME } from "./env.js";

export type StackOutputs = { EventsBucketName: string; ReactorFunctionName: string; DispatcherFunctionName: string };

/** The deployed stack's outputs (bucket and function names). */
export async function stackOutputs(): Promise<StackOutputs> {
  const result = await new CloudFormationClient({ region: REGION }).send(new DescribeStacksCommand({ StackName: STACK_NAME }));
  const outputs = Object.fromEntries((result.Stacks?.[0]?.Outputs ?? []).map((o) => [o.OutputKey, o.OutputValue]));
  for (const key of ["EventsBucketName", "ReactorFunctionName", "DispatcherFunctionName"]) {
    if (!outputs[key]) throw new Error(`Stack ${STACK_NAME} has no output ${key}`);
  }
  return outputs as StackOutputs;
}
