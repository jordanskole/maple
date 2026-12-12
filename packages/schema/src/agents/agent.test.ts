import { describe, expect, it } from "vitest";
import { PLACEHOLDER_MEMBERS } from "../identity/fixtures.js";
import {
  AgentConfigSchema,
  AgentHandleSchema,
  AgentSchema,
  HOUSE_AGENT,
  HOUSE_AGENT_CONFIG,
  PLACEHOLDER_PARENT_AGENTS,
  PLACEHOLDER_PRIVATE_ROOMS,
} from "./index.js";
import { timeOfEventId } from "../events/ids.js";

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

describe("the placeholder parents' agents and private rooms", () => {
  it("are valid, each owned by its own parent, and the rooms hold the parent and the agent", () => {
    expect(PLACEHOLDER_PARENT_AGENTS.map((a) => [a.agent.displayName, a.agent.handle, a.agent.ownerIds])).toEqual([
      ["Agent A", "agent-a", [PLACEHOLDER_MEMBERS[0]!.id]],
      ["Agent B", "agent-b", [PLACEHOLDER_MEMBERS[1]!.id]],
    ]);
    for (const { agent, config } of PLACEHOLDER_PARENT_AGENTS) {
      expect(AgentSchema.parse(agent)).toEqual(agent);
      expect(AgentConfigSchema.parse(config).model).toEqual(HOUSE_AGENT_CONFIG.model);
      expect(config.systemPrompt).toContain(agent.displayName);
      expect(config.systemPrompt).not.toContain("Maple");
      expect(config.systemPrompt).not.toMatch(/group chat|only to the message that mentioned/i);
      expect(config.systemPrompt).toMatch(/private chat/);
      expect(config.systemPrompt).toMatch(/every message/);
      expect(config.systemPrompt).toContain(`Parent ${agent.displayName.slice(-1)}`);
      expect(agent.permissions).toEqual(["create:message@self"]);
    }
    expect(PLACEHOLDER_PRIVATE_ROOMS).toEqual([
      expect.objectContaining({ name: "Parent A & Agent A", memberIds: [PLACEHOLDER_MEMBERS[0]!.id, PLACEHOLDER_PARENT_AGENTS[0]!.agent.id] }),
      expect.objectContaining({ name: "Parent B & Agent B", memberIds: [PLACEHOLDER_MEMBERS[1]!.id, PLACEHOLDER_PARENT_AGENTS[1]!.agent.id] }),
    ]);
  });

  it("have distinct UUID v7 ids", () => {
    const ids = [...PLACEHOLDER_PARENT_AGENTS.map((a) => a.agent.id), ...PLACEHOLDER_PRIVATE_ROOMS.map((r) => r.id)];
    expect(new Set(ids).size).toBe(4);
    for (const id of ids) expect(() => timeOfEventId(id)).not.toThrow();
  });
});
