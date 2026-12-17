import type { ApiClient } from "@maple/identity";
import {
  AutomationDetailSchema,
  AutomationRunSchema,
  AutomationSummarySchema,
  SaveAutomationResponseSchema,
  type AutomationDetail,
  type AutomationRun,
  type AutomationSummary,
  type SaveAutomationRequest,
  type SaveAutomationResponse,
} from "@maple/schema";

const automationPath = (id: string) => `/v1/automations/${encodeURIComponent(id)}`;

/** Every call the automations hooks make to the API. */
export const automationsApi = (client: ApiClient) => ({
  list: (): Promise<AutomationSummary[]> => client.request("GET", "/v1/automations", { schema: AutomationSummarySchema.array() }),
  get: (id: string): Promise<AutomationDetail> => client.request("GET", automationPath(id), { schema: AutomationDetailSchema }),
  save: (body: SaveAutomationRequest): Promise<SaveAutomationResponse> =>
    client.request("POST", "/v1/automations", { schema: SaveAutomationResponseSchema, body }),
  setEnabled: (id: string, enabled: boolean): Promise<AutomationDetail> =>
    client.request("PATCH", automationPath(id), { schema: AutomationDetailSchema, body: { enabled } }),
  listRuns: (id: string): Promise<AutomationRun[]> => client.request("GET", `${automationPath(id)}/runs`, { schema: AutomationRunSchema.array() }),
  /** The API's answer is not used: the run starts a moment later, and shows up in the runs. */
  runNow: (id: string): Promise<void> => client.request("POST", `${automationPath(id)}/runs`, { schema: { parse: () => undefined } }),
});
export type AutomationsApi = ReturnType<typeof automationsApi>;
