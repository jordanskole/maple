export type AutomationSummary = { id: string; name: string; enabled: boolean };

/** The household's automations. No API exists yet, so there are none. */
export async function listAutomations(): Promise<AutomationSummary[]> {
  return [];
}
