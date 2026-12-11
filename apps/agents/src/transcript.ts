import type { Message } from "@maple/schema";

/** The chat so far as `Name: body` lines, ending with the instruction to reply. */
export function buildTranscript(
  messages: readonly Message[],
  names: ReadonlyMap<string, string>,
  agentDisplayName: string,
): string {
  const lines = messages.map((m) => `${names.get(m.authorId) ?? "Someone"}: ${m.body}`);
  return `${lines.join("\n")}\n\nReply as ${agentDisplayName} to the latest message that mentions you.`;
}
