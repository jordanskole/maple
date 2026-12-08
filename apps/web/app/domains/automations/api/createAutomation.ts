import type { AutomationConfig } from "@maple/schema";

/** Save a new automation. No API exists yet; this is where the call goes. */
export async function createAutomation(_input: { name: string; config: AutomationConfig }): Promise<never> {
  throw new Error("Saving automations is not available yet");
}
