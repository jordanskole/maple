import {
  BedrockRuntimeClient,
  type ContentBlock,
  ConverseCommand,
  type ConverseCommandOutput,
  type StopReason,
} from "@aws-sdk/client-bedrock-runtime";
import { mockClient } from "aws-sdk-client-mock";
import { beforeEach, describe, expect, it } from "vitest";
import { ask } from "./ask.js";

const bedrock = mockClient(BedrockRuntimeClient);
const client = new BedrockRuntimeClient({ region: "us-east-2" });
const request = { system: "SYSTEM", content: "CONTENT" };
const thinking: ContentBlock = { reasoningContent: { redactedContent: new Uint8Array([1]) } };

const answer = (stopReason: StopReason, ...content: ContentBlock[]): ConverseCommandOutput => ({
  $metadata: {},
  metrics: undefined,
  stopReason,
  output: { message: { role: "assistant", content } },
  usage: { inputTokens: 4, cacheWriteInputTokens: 100, cacheReadInputTokens: 20, outputTokens: 7, totalTokens: 131 },
});
const efforts = () =>
  bedrock.commandCalls(ConverseCommand).map((call) => call.args[0].input.additionalModelRequestFields);

describe("ask", () => {
  beforeEach(() => bedrock.reset());

  it("asks once at medium effort", async () => {
    bedrock.on(ConverseCommand).resolves(answer("end_turn", thinking, { text: "Looks " }, { text: "fine." }));
    const { report, usage } = await ask(client, "MODEL", request);
    expect(report).toBe("Looks fine.");
    expect(usage).toEqual([{ effort: "medium", inputTokens: 124, outputTokens: 7 }]);
    expect(bedrock.commandCalls(ConverseCommand).map((call) => call.args[0].input)).toEqual([
      {
        modelId: "MODEL",
        system: [{ text: "SYSTEM" }],
        messages: [{ role: "user", content: [{ text: "CONTENT" }] }],
        inferenceConfig: { maxTokens: 30_000 },
        additionalModelRequestFields: { reasoning_config: "medium" },
      },
    ]);
  });

  it("tries once more at low effort when it runs out of room", async () => {
    bedrock
      .on(ConverseCommand)
      .resolvesOnce(answer("max_tokens", thinking))
      .resolves(answer("end_turn", { text: "Fine." }));
    const { report, usage } = await ask(client, "MODEL", request);
    expect(report).toBe("Fine.");
    expect(efforts()).toEqual([{ reasoning_config: "medium" }, { reasoning_config: "low" }]);
    expect(usage.map((attempt) => attempt.effort)).toEqual(["medium", "low"]);
  });

  it("does not return a review that was cut off", async () => {
    bedrock
      .on(ConverseCommand)
      .resolvesOnce(answer("max_tokens", { text: "The first problem is" }))
      .resolves(answer("end_turn", { text: "All of it." }));
    expect((await ask(client, "MODEL", request)).report).toBe("All of it.");
  });

  it("tries again when the answer has no text", async () => {
    bedrock
      .on(ConverseCommand)
      .resolvesOnce(answer("end_turn", thinking, { text: " \n" }))
      .resolves(answer("end_turn", { text: "Fine." }));
    expect((await ask(client, "MODEL", request)).report).toBe("Fine.");
  });

  it("fails after the second try", async () => {
    bedrock.on(ConverseCommand).resolves(answer("max_tokens", thinking));
    await expect(ask(client, "MODEL", request)).rejects.toThrow(/no review/);
    expect(efforts()).toHaveLength(2);
  });

  it("fails at once on any other ending", async () => {
    bedrock.on(ConverseCommand).resolves(answer("content_filtered", { text: "Half" }));
    await expect(ask(client, "MODEL", request)).rejects.toThrow(/content_filtered/);
    expect(efforts()).toHaveLength(1);
  });
});
