import { AgentSummarySchema, type AgentSummary } from "@maple/schema";
import { useQuery } from "@tanstack/react-query";
import { useSession } from "~/domains/identity";

async function fetchAgents(householdId: string): Promise<AgentSummary[]> {
  const response = await fetch(`/api/agents?householdId=${encodeURIComponent(householdId)}`);
  if (!response.ok) throw new Error(`Listing agents failed (${response.status})`);
  return AgentSummarySchema.array().parse(await response.json());
}

/** The household's agents; empty while loading or if the list can't be fetched. */
export function useAgents(): AgentSummary[] {
  const { session } = useSession();
  const { data } = useQuery({
    queryKey: ["agents", session.householdId],
    queryFn: () => fetchAgents(session.householdId),
  });
  return data ?? [];
}
