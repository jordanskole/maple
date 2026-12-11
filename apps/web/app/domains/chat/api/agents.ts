import { AgentSummarySchema, type AgentSummary } from "@maple/schema";
import { useQuery } from "@tanstack/react-query";
import { useSession } from "~/domains/identity";

async function fetchAgents(householdId: string): Promise<AgentSummary[]> {
  const response = await fetch(`/api/agents?householdId=${encodeURIComponent(householdId)}`);
  if (!response.ok) throw new Error(`Listing agents failed (${response.status})`);
  return AgentSummarySchema.array().parse(await response.json());
}

/** Whether the agent list has loaded. A list that loaded once stays `ready` even if a refetch fails. */
export type AgentListStatus = "loading" | "error" | "ready";

/** The household's agents and whether they have loaded; `agents` is empty until they have. */
export function useAgentList(): { agents: AgentSummary[]; status: AgentListStatus } {
  const { session } = useSession();
  const { data, isError } = useQuery({
    queryKey: ["agents", session.householdId],
    queryFn: () => fetchAgents(session.householdId),
  });
  if (data !== undefined) return { agents: data, status: "ready" };
  return { agents: [], status: isError ? "error" : "loading" };
}

/** The household's agents; empty while loading or if the list can't be fetched. */
export function useAgents(): AgentSummary[] {
  return useAgentList().agents;
}
