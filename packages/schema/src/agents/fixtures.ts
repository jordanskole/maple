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
