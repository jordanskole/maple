import { onlineManager, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ApiClient } from "@maple/identity";
import {
  TeamProvider,
  useAddMember,
  useAssignRoles,
  useMembers,
  useRemoveMember,
  useRenameMember,
  useResetPassword,
  useRestoreMember,
  useRoles,
  useSetUpSignIn,
  useSetUsername,
} from "./index.js";

afterEach(() => {
  cleanup();
  onlineManager.setOnline(true);
});

const ID = "0190a000-0000-7000-8000-000000000001";
const ROLE = "0190a000-0000-7000-8000-0000000000a1";
const PASSWORD = "Zq9-correct-horse-battery";

const member = (displayName = "Parent A") => ({
  id: ID,
  displayName,
  roles: [{ id: ROLE, name: "parent", permissions: ["read:member@household"] }],
  account: { username: "parent-a" },
  removedAt: null,
});
const credentials = { member: member(), username: "parent-a", password: PASSWORD };

type Call = { method: string; path: string; body: unknown };

function fakeClient(respond: (method: string, path: string) => unknown | Promise<unknown>) {
  const calls: Call[] = [];
  const client: ApiClient = {
    async request(method, path, { schema, body }) {
      calls.push({ method, path, body });
      return schema.parse(await respond(method, path));
    },
  };
  return { client, calls };
}

const membersCalls = (calls: Call[]) => calls.filter((c) => c.method === "GET" && c.path === "/v1/members");

function setup(client: ApiClient) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>
      <TeamProvider client={client}>{children}</TeamProvider>
    </QueryClientProvider>
  );
  return { queryClient, wrapper };
}

/** Every value in both caches, as one string, to search for a password. */
function cachesAsText(queryClient: QueryClient): string {
  const queries = queryClient.getQueryCache().getAll().map((q) => ({ key: q.queryKey, state: q.state }));
  const mutations = queryClient
    .getMutationCache()
    .getAll()
    .map((m) => ({ key: m.options.mutationKey, vars: m.state.variables, state: m.state }));
  return JSON.stringify({ queries, mutations });
}

const MUTATIONS = [
  { name: "useAddMember", hook: useAddMember, vars: { displayName: "Kid", username: "kid-1", roleIds: [ROLE] }, method: "POST", path: "/v1/members", body: { displayName: "Kid", username: "kid-1", roleIds: [ROLE] }, response: credentials },
  { name: "useSetUpSignIn", hook: useSetUpSignIn, vars: { id: "a/b?c", username: "kid-1" }, method: "POST", path: "/v1/members/a%2Fb%3Fc/account", body: { username: "kid-1" }, response: credentials },
  { name: "useRenameMember", hook: useRenameMember, vars: { id: "a/b?c", displayName: "New" }, method: "PATCH", path: "/v1/members/a%2Fb%3Fc", body: { displayName: "New" }, response: member("New") },
  { name: "useSetUsername", hook: useSetUsername, vars: { id: "a/b?c", username: "new-name" }, method: "PUT", path: "/v1/members/a%2Fb%3Fc/username", body: { username: "new-name" }, response: member() },
  { name: "useAssignRoles", hook: useAssignRoles, vars: { id: "a/b?c", roleIds: [ROLE] }, method: "PUT", path: "/v1/members/a%2Fb%3Fc/roles", body: { roleIds: [ROLE] }, response: member() },
  { name: "useResetPassword", hook: useResetPassword, vars: { id: "a/b?c" }, method: "POST", path: "/v1/members/a%2Fb%3Fc/password", body: undefined, response: credentials },
  { name: "useRemoveMember", hook: useRemoveMember, vars: { id: "a/b?c" }, method: "DELETE", path: "/v1/members/a%2Fb%3Fc", body: undefined, response: member() },
  { name: "useRestoreMember", hook: useRestoreMember, vars: { id: "a/b?c" }, method: "POST", path: "/v1/members/a%2Fb%3Fc/restore", body: undefined, response: member() },
] as const;

// The hooks have different variable types; the table drives them through one loose shape.
type AnyMutation = { mutateAsync(vars: never): Promise<unknown>; reset(): void; data?: { password?: string } };
const loose = (hook: unknown) => hook as () => AnyMutation;

describe("queries", () => {
  it("useMembers requests GET /v1/members", async () => {
    const { client, calls } = fakeClient(() => [member()]);
    const { wrapper } = setup(client);
    const { result } = renderHook(() => useMembers(), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(calls).toEqual([{ method: "GET", path: "/v1/members", body: undefined }]);
    expect(result.current.data?.[0]?.displayName).toBe("Parent A");
  });

  it("useRoles requests GET /v1/roles", async () => {
    const { client, calls } = fakeClient(() => [{ id: ROLE, name: "parent", permissions: [] }]);
    const { wrapper } = setup(client);
    const { result } = renderHook(() => useRoles(), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(calls).toEqual([{ method: "GET", path: "/v1/roles", body: undefined }]);
  });

  it("parses responses with the schema", async () => {
    const { client } = fakeClient(() => [{ nonsense: true }]);
    const { wrapper } = setup(client);
    const { result } = renderHook(() => useMembers(), { wrapper });
    await waitFor(() => expect(result.current.isError).toBe(true));
  });

  it("does not retry a refusal, but retries other errors under the app's default", async () => {
    class Refused extends Error {
      override name = "ApiRequestError";
    }
    const refused = vi.fn(async () => {
      throw new Refused("no");
    });
    const unreachable = vi.fn(async () => {
      throw new Error("down");
    });
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: 1, retryDelay: 1 } } });
    const wrap = (request: unknown) => ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={queryClient}>
        <TeamProvider client={{ request } as ApiClient}>{children}</TeamProvider>
      </QueryClientProvider>
    );
    const a = renderHook(() => useMembers(), { wrapper: wrap(refused) });
    await waitFor(() => expect(a.result.current.isError).toBe(true));
    expect(refused).toHaveBeenCalledTimes(1);
    expect(a.result.current.error).toBeInstanceOf(Refused);
    a.unmount();
    queryClient.clear();
    const b = renderHook(() => useMembers(), { wrapper: wrap(unreachable) });
    await waitFor(() => expect(b.result.current.isError).toBe(true));
    expect(unreachable).toHaveBeenCalledTimes(2);
  });

  it("uses the new client when the prop changes", async () => {
    const first = fakeClient(() => member("First"));
    const second = fakeClient(() => member("Second"));
    let current = first.client;
    const queryClient = new QueryClient();
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={queryClient}>
        <TeamProvider client={current}>{children}</TeamProvider>
      </QueryClientProvider>
    );
    const { result, rerender } = renderHook(() => useRenameMember(), { wrapper });
    current = second.client;
    rerender();
    await act(async () => {
      await result.current.mutateAsync({ id: ID, displayName: "x" });
    });
    expect(first.calls).toHaveLength(0);
    expect(second.calls).toHaveLength(1);
  });
});

describe("mutations", () => {
  it.each(MUTATIONS)("$name sends the right method, path and body, then refetches members", async ({ hook, vars, method, path, body, response }) => {
    const { client, calls } = fakeClient((m) => (m === "GET" ? [member()] : response));
    const { wrapper } = setup(client);
    const { result } = renderHook(() => ({ members: useMembers(), mutation: loose(hook)() }), { wrapper });
    await waitFor(() => expect(result.current.members.isSuccess).toBe(true));
    expect(membersCalls(calls)).toHaveLength(1);

    await act(async () => {
      await result.current.mutation.mutateAsync(vars as never);
    });

    expect(calls.filter((c) => c.method !== "GET")).toEqual([{ method, path, body }]);
    await waitFor(() => expect(membersCalls(calls)).toHaveLength(2));
  });

  it("refetches members even when adding fails", async () => {
    const failure = new Error("half-finished");
    const { client, calls } = fakeClient((m) => {
      if (m === "GET") return [member()];
      throw failure;
    });
    const { wrapper } = setup(client);
    const { result } = renderHook(() => ({ members: useMembers(), add: useAddMember() }), { wrapper });
    await waitFor(() => expect(result.current.members.isSuccess).toBe(true));
    await act(async () => {
      await expect(result.current.add.mutateAsync({ displayName: "Kid", username: "kid-1", roleIds: [ROLE] })).rejects.toBe(failure);
    });
    await waitFor(() => expect(membersCalls(calls)).toHaveLength(2));
    expect(result.current.add.error).toBe(failure);
  });

  it("settles without waiting for the members refetch, and a failed refetch does not fail the mutation", async () => {
    let gets = 0;
    const { client } = fakeClient(async (m) => {
      if (m !== "GET") return member("Renamed");
      gets++;
      if (gets === 1) return [member()];
      await new Promise((resolve) => setTimeout(resolve, 200));
      throw new Error("list is down");
    });
    const { wrapper } = setup(client);
    const { result } = renderHook(() => ({ members: useMembers(), rename: useRenameMember() }), { wrapper });
    await waitFor(() => expect(result.current.members.isSuccess).toBe(true));
    await act(async () => {
      await result.current.rename.mutateAsync({ id: ID, displayName: "Renamed" });
    });
    await waitFor(() => expect(result.current.rename.isSuccess).toBe(true));
    expect(result.current.members.isFetching).toBe(true);
    await waitFor(() => expect(result.current.members.isFetching).toBe(false), { timeout: 2000 });
    expect(result.current.rename.isSuccess).toBe(true);
  });

  it("does not retry a failed mutation, and hands the client's error over unchanged", async () => {
    const failure = Object.assign(new Error("Nope"), { name: "ApiRequestError", status: 403 });
    const request = vi.fn(async (_method: string) => {
      throw failure;
    });
    const queryClient = new QueryClient({ defaultOptions: { mutations: { retry: 3, retryDelay: 1 } } });
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={queryClient}>
        <TeamProvider client={{ request } as unknown as ApiClient}>{children}</TeamProvider>
      </QueryClientProvider>
    );
    const { result } = renderHook(() => useRemoveMember(), { wrapper });
    await act(async () => {
      await expect(result.current.mutateAsync({ id: ID })).rejects.toBe(failure);
    });
    expect(request.mock.calls.filter(([m]) => m === "DELETE")).toHaveLength(1);
  });

  it.each([
    ["useAddMember", useAddMember, { displayName: "Kid", username: "kid-1", roleIds: [ROLE] }],
    ["useSetUpSignIn", useSetUpSignIn, { id: ID, username: "kid-1" }],
    ["useResetPassword", useResetPassword, { id: ID }],
  ] as const)("keeps no password in the query or mutation cache after reset(): %s", async (_name, hook, vars) => {
    const { client } = fakeClient((m) => (m === "GET" ? [member()] : credentials));
    const { wrapper, queryClient } = setup(client);
    const { result } = renderHook(() => ({ members: useMembers(), mutation: loose(hook)() }), { wrapper });
    await waitFor(() => expect(result.current.members.isSuccess).toBe(true));
    await act(async () => {
      await result.current.mutation.mutateAsync(vars as never);
    });
    await waitFor(() => expect(result.current.mutation.data?.password).toBe(PASSWORD));
    await waitFor(() => expect(result.current.members.isFetching).toBe(false));
    // Not in any query or key, even while the dialog still shows it.
    expect(JSON.stringify(queryClient.getQueryCache().getAll().map((q) => [q.queryKey, q.state.data]))).not.toContain(PASSWORD);

    act(() => result.current.mutation.reset());
    await waitFor(() => expect(result.current.mutation.data).toBeUndefined());
    expect(cachesAsText(queryClient)).not.toContain(PASSWORD);
    expect(queryClient.getMutationCache().getAll()).toHaveLength(0);

    // And on unmount without reset().
    const second = renderHook(() => loose(hook)(), { wrapper });
    await act(async () => {
      await second.result.current.mutateAsync(vars as never);
    });
    expect(cachesAsText(queryClient)).toContain(PASSWORD); // the search can see a password while a mutation holds it
    second.unmount();
    await waitFor(() => expect(queryClient.getMutationCache().getAll()).toHaveLength(0));
    expect(cachesAsText(queryClient)).not.toContain(PASSWORD);
  });
});

describe("with the browser offline", () => {
  const offlineClient = () => {
    const request = vi.fn(async (_method: string, _path: string) => {
      throw new Error("Maple can't reach its server.");
    });
    return { request, client: { request } as unknown as ApiClient };
  };

  it("a mutation fails at once, and is not sent when the connection returns", async () => {
    onlineManager.setOnline(false);
    const { client, request } = offlineClient();
    const { wrapper } = setup(client);
    const { result } = renderHook(() => useRemoveMember(), { wrapper });
    act(() => result.current.mutate({ id: ID }));
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(result.current.isPaused).toBe(false);
    expect(request).toHaveBeenCalledTimes(1);

    act(() => onlineManager.setOnline(true));
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(request).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["useMembers", useMembers],
    ["useRoles", useRoles],
  ] as const)("%s fails rather than waiting, and loads again when the connection returns", async (_name, hook) => {
    onlineManager.setOnline(false);
    const { client, request } = offlineClient();
    const { wrapper } = setup(client);
    const { result } = renderHook(() => hook(), { wrapper });
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(result.current.fetchStatus).toBe("idle");
    expect(request).toHaveBeenCalledTimes(1);

    act(() => onlineManager.setOnline(true));
    await waitFor(() => expect(request).toHaveBeenCalledTimes(2));
  });
});

describe("TeamProvider", () => {
  it("throws a clear error outside TeamProvider", () => {
    const queryClient = new QueryClient();
    const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(() => renderHook(() => useMembers(), { wrapper })).toThrow(/TeamProvider/);
    error.mockRestore();
  });
});
