import { HouseholdRoleSchema, TeamMemberSchema, type HouseholdRole, type TeamMember } from "@maple/schema";
import { useQuery, useQueryClient, type QueryClient, type UseQueryResult } from "@tanstack/react-query";
import { useTeamClient } from "./context.js";

export const MEMBERS_KEY = ["team", "members"] as const;
export const ROLES_KEY = ["team", "roles"] as const;

const listOf = <T>(schema: { parse(data: unknown): T }) => ({
  parse: (data: unknown): T[] => {
    if (!Array.isArray(data)) throw new TypeError("Expected a list");
    return data.map((item) => schema.parse(item));
  },
});
const MembersSchema = listOf(TeamMemberSchema);
const RolesSchema = listOf(HouseholdRoleSchema);

/** The API refused (a 401 or 403 won't change on its own). Matched by name: this package imports only types from the client's. */
const isRefusal = (error: unknown) => error instanceof Error && error.name === "ApiRequestError";

/** A refusal is not retried; anything else follows the app's own default for queries. */
function retryPolicy(queryClient: QueryClient) {
  return (failureCount: number, error: Error): boolean => {
    if (isRefusal(error)) return false;
    const fallback = queryClient.getDefaultOptions().queries?.retry ?? 3;
    if (typeof fallback === "function") return fallback(failureCount, error);
    if (typeof fallback === "number") return failureCount < fallback;
    return fallback;
  };
}

export function useMembers(): UseQueryResult<TeamMember[]> {
  const client = useTeamClient();
  const queryClient = useQueryClient();
  return useQuery({
    queryKey: MEMBERS_KEY,
    queryFn: () => client.request("GET", "/v1/members", { schema: MembersSchema }),
    retry: retryPolicy(queryClient),
  });
}

export function useRoles(): UseQueryResult<HouseholdRole[]> {
  const client = useTeamClient();
  const queryClient = useQueryClient();
  return useQuery({
    queryKey: ROLES_KEY,
    queryFn: () => client.request("GET", "/v1/roles", { schema: RolesSchema }),
    retry: retryPolicy(queryClient),
  });
}
