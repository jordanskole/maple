import { PLACEHOLDER_HOUSEHOLD, PLACEHOLDER_MEMBERS } from "../identity/fixtures.js";
import type { Member } from "../identity/member.js";
import type { Agent, AgentConfig } from "./agent.js";

function placeholderMember(displayName: string): Member {
  const member = PLACEHOLDER_MEMBERS.find((m) => m.displayName === displayName);
  if (!member) throw new Error(`No placeholder member named ${displayName}`);
  return member;
}

/** The household's assistant, owned by the two placeholder parents. */
export const HOUSE_AGENT: Agent = {
  id: "01a252f3-3410-7c1e-9a2b-6d3f4e5a6b7c",
  householdId: PLACEHOLDER_HOUSEHOLD.id,
  ownerIds: [placeholderMember("Parent A").id, placeholderMember("Parent B").id],
  handle: "maple",
  displayName: "Maple",
  permissions: ["create:message@self"],
};

export const HOUSE_AGENT_CONFIG: AgentConfig = {
  systemPrompt:
    "You are Maple, the household's assistant. You are in a family group chat with two parents and three kids aged 5 to 10. Reply only to the message that mentioned you. Keep replies short, warm and plain, suitable for every reader in the chat.",
  model: { provider: "bedrock", modelId: "us.amazon.ergo-1.0", region: "us-east-2" },
};

function parentAgent(
  owner: string,
  name: string,
  handle: string,
  id: string,
): { agent: Agent; config: AgentConfig } {
  return {
    agent: {
      id,
      householdId: PLACEHOLDER_HOUSEHOLD.id,
      ownerIds: [placeholderMember(owner).id],
      handle,
      displayName: name,
      permissions: ["create:message@self"],
    },
    config: {
      ...HOUSE_AGENT_CONFIG,
      systemPrompt: `You are ${name}, ${owner}'s personal assistant. This is a private chat with ${owner} alone. Answer every message they send. Keep replies short, warm and plain.`,
    },
  };
}

const agentA = parentAgent("Parent A", "Agent A", "agent-a", "01a26a1f-d200-705d-a312-77dfeed89e9f");
const agentB = parentAgent("Parent B", "Agent B", "agent-b", "01a26a1f-d201-78ef-be94-dd204ed3027d");

/** A personal agent for each placeholder parent, for development: real ones wait for agent management. */
export const PLACEHOLDER_PARENT_AGENTS: readonly { agent: Agent; config: AgentConfig }[] = [agentA, agentB];

/** What a private room is seeded from. */
export type PrivateRoomSeed = { id: string; householdId: string; name: string; memberIds: readonly string[] };

/** A private room for each parent and their agent, for development. */
export const PLACEHOLDER_PRIVATE_ROOMS: readonly PrivateRoomSeed[] = [
  {
    id: "01a26a1f-d202-786a-a789-dc01e0f76ff4",
    householdId: PLACEHOLDER_HOUSEHOLD.id,
    name: "Parent A & Agent A",
    memberIds: [placeholderMember("Parent A").id, agentA.agent.id],
  },
  {
    id: "01a26a1f-d203-7256-969e-6865a2693ce1",
    householdId: PLACEHOLDER_HOUSEHOLD.id,
    name: "Parent B & Agent B",
    memberIds: [placeholderMember("Parent B").id, agentB.agent.id],
  },
];
