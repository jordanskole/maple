import { type BedrockRuntimeClient, ConverseCommand } from "@aws-sdk/client-bedrock-runtime";

/** `inputTokens` includes cached ones: some models report most of the prompt there. */
export type Usage = { effort: "medium" | "low"; inputTokens: number; outputTokens: number };

/**
 * Reasoning counts towards this too. Kimi K3.1 used 5,000 to 13,500 tokens on real PRs.
 * Ergo could use 80,000 and write nothing, so check this before changing the model.
 */
const MAX_OUTPUT_TOKENS = 30_000;

/**
 * Asks for a review, and once more with less reasoning if the model ran out of room
 * or wrote nothing. A review that was cut off is never returned.
 */
export async function ask(
  client: BedrockRuntimeClient,
  model: string,
  request: { system: string; content: string },
): Promise<{ report: string; usage: Usage[] }> {
  const usage: Usage[] = [];
  for (const effort of ["medium", "low"] as const) {
    const answer = await client.send(
      new ConverseCommand({
        modelId: model,
        system: [{ text: request.system }],
        messages: [{ role: "user", content: [{ text: request.content }] }],
        inferenceConfig: { maxTokens: MAX_OUTPUT_TOKENS },
        // Models that do not know this name, or the value, ignore it without an error. GLM 5 and DeepSeek V3.2 reason only at "high".
        additionalModelRequestFields: { reasoning_config: effort },
      }),
    );
    const { inputTokens = 0, cacheReadInputTokens = 0, cacheWriteInputTokens = 0, outputTokens = 0 } = answer.usage ?? {};
    usage.push({ effort, inputTokens: inputTokens + cacheReadInputTokens + cacheWriteInputTokens, outputTokens });

    if (answer.stopReason !== "end_turn" && answer.stopReason !== "max_tokens") {
      throw new Error(`The model stopped early: ${answer.stopReason}`);
    }
    const report = (answer.output?.message?.content ?? []).map((block) => block.text ?? "").join("");
    if (answer.stopReason === "end_turn" && report.trim() !== "") return { report, usage };
  }
  throw new Error(`The model wrote no review in two tries: ${JSON.stringify(usage)}`);
}
