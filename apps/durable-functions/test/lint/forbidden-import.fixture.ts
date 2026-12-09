// Deliberately breaks the seam: only src/adapters/aws-durable may import the durable SDK.
import { withDurableExecution } from "@aws/durable-execution-sdk-js";

export const wrapped = withDurableExecution;
