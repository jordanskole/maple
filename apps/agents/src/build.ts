import { Agent, BedrockModel } from "@strands-agents/sdk";
import type { LoadedAgent } from "./load.js";

/**
 * Build a Strands agent from a loaded definition. Only constructs objects; nothing calls the model.
 *
 * `config.reasoning.effort` is deliberately not mapped: neither the Strands BedrockModel options nor
 * any Ergo Bedrock documentation we could reach names a request field for it, and a guessed field
 * could make Bedrock reject requests. Map it to `additionalRequestFields` once Ergo documents one.
 */
export function buildStrandsAgent(loaded: LoadedAgent): Agent {
  const { model, systemPrompt } = loaded.config;
  return new Agent({
    model: new BedrockModel({ modelId: model.modelId, region: model.region }),
    systemPrompt,
    printer: false,
  });
}
