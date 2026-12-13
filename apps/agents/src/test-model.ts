import { Agent, Model, type BaseModelConfig, type ModelStreamEvent, type StopReason } from "@strands-agents/sdk";

/** For tests: a model that says these words and stops for this reason, without a network. */
class ScriptedModel extends Model {
  private config: BaseModelConfig = { modelId: "scripted" };

  constructor(
    private readonly words: readonly string[],
    private readonly stopReason: StopReason,
    private readonly redactTo?: string,
  ) {
    super();
  }

  updateConfig(config: BaseModelConfig): void {
    this.config = { ...this.config, ...config };
  }

  getConfig(): BaseModelConfig {
    return this.config;
  }

  async *stream(): AsyncGenerator<ModelStreamEvent> {
    yield { type: "modelMessageStartEvent", role: "assistant" };
    yield { type: "modelContentBlockStartEvent" };
    for (const text of this.words) yield { type: "modelContentBlockDeltaEvent", delta: { type: "textDelta", text } };
    yield { type: "modelContentBlockStopEvent" };
    yield { type: "modelMessageStopEvent", stopReason: this.stopReason };
    // Bedrock's order: the guardrail's verdict comes after the message.
    if (this.redactTo !== undefined) yield { type: "modelRedactionEvent", outputRedaction: { replaceContent: this.redactTo } };
  }
}

/** For tests: the real Strands agent loop on a scripted model, so a run ends as it would in use. */
export function scriptedRun(words: readonly string[], stopReason: StopReason, redactTo?: string) {
  return (signal: AbortSignal) =>
    new Agent({ model: new ScriptedModel(words, stopReason, redactTo), printer: false }).stream("Hello", { cancelSignal: signal });
}
