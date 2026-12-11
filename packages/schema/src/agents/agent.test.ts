import { describe, expect, it } from "vitest";
import { PLACEHOLDER_MEMBERS } from "../identity/fixtures.js";
import {
  AgentConfigSchema,
  AgentHandleSchema,
  AgentSchema,
  HOUSE_AGENT,
  HOUSE_AGENT_CONFIG,
} from "./index.js";

describe("HOUSE_AGENT", () => {
  it("parses as an Agent owned by the two parents", () => {
    expect(AgentSchema.parse(HOUSE_AGENT)).toEqual(HOUSE_AGENT);
    expect(HOUSE_AGENT.ownerIds).toEqual([PLACEHOLDER_MEMBERS[0]!.id, PLACEHOLDER_MEMBERS[1]!.id]);
  });

  it("is the Maple agent with the self-scoped message permission", () => {
    expect(HOUSE_AGENT).toMatchObject({
      id: "01a252f3-3410-7c1e-9a2b-6d3f4e5a6b7c",
      handle: "maple",
      displayName: "Maple",
      permissions: ["create:message@self"],
    });
  });
});

describe("HOUSE_AGENT_CONFIG", () => {
  it("parses and points at the Bedrock model in us-east-2", () => {
    expect(AgentConfigSchema.parse(HOUSE_AGENT_CONFIG)).toEqual(HOUSE_AGENT_CONFIG);
    expect(HOUSE_AGENT_CONFIG.model).toEqual({
      provider: "bedrock",
      modelId: "us.amazon.ergo-1.0",
      region: "us-east-2",
    });
    expect(HOUSE_AGENT_CONFIG.systemPrompt).toBe(
      "You are Maple, the household's assistant. You are in a family group chat with two parents and three kids aged 5 to 10. Reply only to the message that mentioned you. Keep replies short, warm and plain, suitable for every reader in the chat.",
    );
  });
});

describe("AgentSchema", () => {
  it("rejects an agent with no owners", () => {
    expect(AgentSchema.safeParse({ ...HOUSE_AGENT, ownerIds: [] }).success).toBe(false);
  });

  it("rejects an agent that lists the same owner twice", () => {
    const owner = HOUSE_AGENT.ownerIds[0]!;
    const result = AgentSchema.safeParse({ ...HOUSE_AGENT, ownerIds: [owner, owner] });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.message).toBe("ownerIds must not repeat an owner");
  });
});

describe("AgentHandleSchema", () => {
  it.each(["Maple", "m", "has space"])("rejects %j", (handle) => {
    expect(AgentHandleSchema.safeParse(handle).success).toBe(false);
  });

  it("accepts a lowercase handle with digits and hyphens", () => {
    expect(AgentHandleSchema.safeParse("maple-2").success).toBe(true);
  });
});

describe("AgentConfigSchema", () => {
  it("rejects a provider other than bedrock", () => {
    const config = { ...HOUSE_AGENT_CONFIG, model: { ...HOUSE_AGENT_CONFIG.model, provider: "openai" } };
    expect(AgentConfigSchema.safeParse(config).success).toBe(false);
  });

  it("rejects an empty system prompt", () => {
    expect(AgentConfigSchema.safeParse({ ...HOUSE_AGENT_CONFIG, systemPrompt: "" }).success).toBe(false);
  });
});
