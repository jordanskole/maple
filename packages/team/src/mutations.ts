import {
  CredentialsResponseSchema,
  TeamMemberSchema,
  type AssignRolesRequest,
  type CreateMemberRequest,
  type CredentialsResponse,
  type RenameMemberRequest,
  type SetUpSignInRequest,
  type SetUsernameRequest,
  type TeamMember,
} from "@maple/schema";
import { useMutation, useQueryClient, type UseMutationResult } from "@tanstack/react-query";
import type { ApiClient } from "@maple/identity";
import { useTeamClient } from "./context.js";
import { MEMBERS_KEY } from "./queries.js";

type Schema<T> = { parse(data: unknown): T };
type Send = { method: string; path: string; body?: unknown };

const memberPath = (id: string) => `/v1/members/${encodeURIComponent(id)}`;

/**
 * One mutation. It settles once the members refetch has started, not finished, so a dialog isn't held open by a slow
 * list, and a failed refetch can't fail a mutation that worked. It refetches on failure too: a half-finished add still
 * lists the person. Never retried, and no optimistic update.
 *
 * `holdsSecret` is for results that contain a password: they get `gcTime: 0`, so the mutation leaves the cache as soon as
 * nothing is observing it (after `reset()` or unmount). Nothing here puts a result in a query or a key.
 */
function useTeamMutation<V, R>(
  schema: Schema<R>,
  toRequest: (variables: V) => Send,
  options: { holdsSecret?: boolean } = {},
): UseMutationResult<R, Error, V> {
  const client: ApiClient = useTeamClient();
  const queryClient = useQueryClient();
  return useMutation<R, Error, V>({
    mutationFn: (variables) => {
      const { method, path, body } = toRequest(variables);
      return client.request(method, path, { schema, ...(body === undefined ? {} : { body }) });
    },
    retry: false,
    // By default a mutation made offline waits, and is sent when the connection returns, long after the person gave up.
    networkMode: "always",
    ...(options.holdsSecret ? { gcTime: 0 } : {}),
    onSettled: () => {
      // Started, not awaited. It does not reject, but make sure nothing here can fail the mutation.
      void queryClient.invalidateQueries({ queryKey: MEMBERS_KEY }).catch(() => {});
    },
  });
}

export function useAddMember() {
  return useTeamMutation<CreateMemberRequest, CredentialsResponse>(
    CredentialsResponseSchema,
    (body) => ({ method: "POST", path: "/v1/members", body }),
    { holdsSecret: true },
  );
}

export function useSetUpSignIn() {
  return useTeamMutation<{ id: string } & SetUpSignInRequest, CredentialsResponse>(
    CredentialsResponseSchema,
    ({ id, ...body }) => ({ method: "POST", path: `${memberPath(id)}/account`, body }),
    { holdsSecret: true },
  );
}

export function useResetPassword() {
  return useTeamMutation<{ id: string }, CredentialsResponse>(
    CredentialsResponseSchema,
    ({ id }) => ({ method: "POST", path: `${memberPath(id)}/password` }),
    { holdsSecret: true },
  );
}

export function useRenameMember() {
  return useTeamMutation<{ id: string } & RenameMemberRequest, TeamMember>(TeamMemberSchema, ({ id, ...body }) => ({
    method: "PATCH",
    path: memberPath(id),
    body,
  }));
}

export function useSetUsername() {
  return useTeamMutation<{ id: string } & SetUsernameRequest, TeamMember>(TeamMemberSchema, ({ id, ...body }) => ({
    method: "PUT",
    path: `${memberPath(id)}/username`,
    body,
  }));
}

export function useAssignRoles() {
  return useTeamMutation<{ id: string } & AssignRolesRequest, TeamMember>(TeamMemberSchema, ({ id, ...body }) => ({
    method: "PUT",
    path: `${memberPath(id)}/roles`,
    body,
  }));
}

export function useRemoveMember() {
  return useTeamMutation<{ id: string }, TeamMember>(TeamMemberSchema, ({ id }) => ({ method: "DELETE", path: memberPath(id) }));
}

export function useRestoreMember() {
  return useTeamMutation<{ id: string }, TeamMember>(TeamMemberSchema, ({ id }) => ({
    method: "POST",
    path: `${memberPath(id)}/restore`,
  }));
}
