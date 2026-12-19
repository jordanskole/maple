import { onlineManager, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiRequestError, type ApiClient } from "@maple/identity";
import {
  ConnectedAppsProvider,
  useAllowApp,
  useAppRequest,
  useConnectedApps,
  useDisconnectApp,
  useRegisteredApps,
  useRegisterApp,
  useRemoveApp,
} from "./index.js";

afterEach(() => {
  cleanup();
  onlineManager.setOnline(true);
});

const ID = "0190a000-0000-7000-8000-000000000001";
const SECRET = "s3cret-Zq9-correct-horse-battery";
const AT = "2026-12-18T10:00:00.000Z";

const registered = (name = "Recipes") => ({
  id: ID,
  name,
  clientId: "client-1",
  redirectUrls: ["https://recipes.example/cb"],
  scopes: ["read:appointment@self"],
  registeredBy: null,
  registeredAt: AT,
  people: 0,
});
const connected = (name = "Recipes") => ({ id: ID, name, scopes: ["read:appointment@self"], allowedAt: AT, lastUsedAt: null });
const registration = { app: registered(), clientSecret: SECRET };
const registerInput = { name: "Recipes", redirectUrls: ["https://recipes.example/cb"], scopes: ["read:appointment@self"] } as never;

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

const listCalls = (calls: Call[], path: string) => calls.filter((c) => c.method === "GET" && c.path === path);

/** Answers the two lists, and a mutation with `response`. */
const answering = (response: unknown) => (method: string, path: string) => {
  if (method !== "GET") return response;
  return path === "/v1/apps" ? { apps: [registered()] } : { apps: [connected()] };
};

function setup(client: ApiClient) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>
      <ConnectedAppsProvider client={client}>{children}</ConnectedAppsProvider>
    </QueryClientProvider>
  );
  return { queryClient, wrapper };
}

/** Every value in both caches, as one string, to search for a secret. */
function cachesAsText(queryClient: QueryClient): string {
  const queries = queryClient.getQueryCache().getAll().map((q) => ({ key: q.queryKey, state: q.state }));
  const mutations = queryClient
    .getMutationCache()
    .getAll()
    .map((m) => ({ key: m.options.mutationKey, vars: m.state.variables, state: m.state }));
  return JSON.stringify({ queries, mutations });
}

const MUTATIONS = [
  { name: "useRegisterApp", hook: useRegisterApp, vars: registerInput, method: "POST", path: "/v1/apps", body: registerInput, response: registration },
  { name: "useRemoveApp", hook: useRemoveApp, vars: { id: "a/b?c" }, method: "DELETE", path: "/v1/apps/a%2Fb%3Fc", body: undefined, response: { id: ID } },
  { name: "useAllowApp", hook: useAllowApp, vars: { id: "a/b?c" }, method: "PUT", path: "/v1/apps/a%2Fb%3Fc/grant", body: undefined, response: connected() },
  { name: "useDisconnectApp", hook: useDisconnectApp, vars: { id: "a/b?c" }, method: "DELETE", path: "/v1/apps/a%2Fb%3Fc/grant", body: undefined, response: { id: ID } },
] as const;

// The hooks have different variable types; the table drives them through one loose shape.
type AnyMutation = { mutateAsync(vars: never): Promise<unknown>; reset(): void; data?: { clientSecret?: string } };
const loose = (hook: unknown) => hook as () => AnyMutation;

describe("queries", () => {
  it("useRegisteredApps requests GET /v1/apps", async () => {
    const { client, calls } = fakeClient(answering(null));
    const { wrapper } = setup(client);
    const { result } = renderHook(() => useRegisteredApps({ enabled: true }), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(calls).toEqual([{ method: "GET", path: "/v1/apps", body: undefined }]);
    expect(result.current.data?.apps[0]?.name).toBe("Recipes");
  });

  it("useRegisteredApps sends nothing when disabled", async () => {
    const { client, calls } = fakeClient(answering(null));
    const { wrapper } = setup(client);
    const { result } = renderHook(() => useRegisteredApps({ enabled: false }), { wrapper });
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(calls).toEqual([]);
    expect(result.current.fetchStatus).toBe("idle");
  });

  it("useConnectedApps requests GET /v1/apps/connected", async () => {
    const { client, calls } = fakeClient(answering(null));
    const { wrapper } = setup(client);
    const { result } = renderHook(() => useConnectedApps(), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(calls).toEqual([{ method: "GET", path: "/v1/apps/connected", body: undefined }]);
  });

  it("useAppRequest encodes the client id and the redirect address", async () => {
    const { client, calls } = fakeClient(() => ({ id: ID, name: "Recipes", scopes: [] }));
    const { wrapper } = setup(client);
    const { result } = renderHook(() => useAppRequest({ clientId: "a&b=c", redirectUri: "https://x.example/cb?d=1&e=2" }), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(calls).toEqual([
      { method: "GET", path: "/v1/apps/request?clientId=a%26b%3Dc&redirectUri=https%3A%2F%2Fx.example%2Fcb%3Fd%3D1%26e%3D2", body: undefined },
    ]);
  });

  it("useAppRequest asks again each time it mounts, so the page shows what the app may do now", async () => {
    let scopes = ["read:appointment@self"];
    const { client, calls } = fakeClient(() => ({ id: ID, name: "Recipes", scopes }));
    const { wrapper } = setup(client);
    const input = { clientId: "client-1", redirectUri: "https://recipes.example/cb" };
    const first = renderHook(() => useAppRequest(input), { wrapper });
    await waitFor(() => expect(first.result.current.data?.scopes).toEqual(["read:appointment@self"]));
    first.unmount();
    await act(() => new Promise((resolve) => setTimeout(resolve, 10))); // the entry is dropped on the next tick

    scopes = [];
    const second = renderHook(() => useAppRequest(input), { wrapper });
    // No kept copy to show first.
    expect(second.result.current.data).toBeUndefined();
    await waitFor(() => expect(second.result.current.data?.scopes).toEqual([]));
    expect(calls).toHaveLength(2);
  });

  it("useAppRequest asks again when it mounts while another screen still shows it, and each sees its own state", async () => {
    let release: () => void = () => {};
    let held = false;
    const { client, calls } = fakeClient(async () => {
      if (held) await new Promise<void>((resolve) => (release = resolve));
      return { id: ID, name: "Recipes", scopes: [] };
    });
    const { wrapper } = setup(client);
    const input = { clientId: "client-1", redirectUri: "https://recipes.example/cb" };
    // The screen reads isFetching, so it re-renders when it changes (results are tracked by the fields read).
    const first = renderHook(
      () => {
        const query = useAppRequest(input);
        return { query, fetching: query.isFetching };
      },
      { wrapper },
    );
    await waitFor(() => expect(first.result.current.query.isSuccess).toBe(true));
    held = true;
    const second = renderHook(() => useAppRequest(input), { wrapper });
    await waitFor(() => expect(calls).toHaveLength(2));
    // The new screen shares the entry: it has the last answer, and both know a check is under way.
    expect(second.result.current.data?.name).toBe("Recipes");
    expect(second.result.current.isFetching).toBe(true);
    await waitFor(() => expect(first.result.current.fetching).toBe(true));
    act(() => release());
    await waitFor(() => expect(first.result.current.fetching).toBe(false));
    expect(second.result.current.isFetching).toBe(false);
    second.unmount();
  });

  it("useAppRequest keeps the old answer while a focus refetch is pending, then shows the changed one", async () => {
    let scopes = ["read:appointment@self"];
    let release: () => void = () => {};
    let held = false;
    const { client } = fakeClient(async () => {
      if (held) await new Promise<void>((resolve) => (release = resolve));
      return { id: ID, name: "Recipes", scopes };
    });
    const { wrapper } = setup(client);
    const { result } = renderHook(() => useAppRequest({ clientId: "client-1", redirectUri: "https://recipes.example/cb" }), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    held = true;
    scopes = [];
    act(() => {
      window.dispatchEvent(new Event("visibilitychange"));
    });
    await waitFor(() => expect(result.current.isFetching).toBe(true));
    expect(result.current.data?.scopes).toEqual(["read:appointment@self"]);
    act(() => release());
    await waitFor(() => expect(result.current.data?.scopes).toEqual([]));
    expect(result.current.isFetching).toBe(false);
  });

  it("useAppRequest reports an error when a refetch is refused", async () => {
    let refuse = false;
    const { client } = fakeClient(() => {
      if (refuse) throw new ApiRequestError({ status: 403, code: "FORBIDDEN", message: "No longer yours" });
      return { id: ID, name: "Recipes", scopes: [] };
    });
    const { wrapper, queryClient } = setup(client);
    const { result } = renderHook(() => useAppRequest({ clientId: "client-1", redirectUri: "https://recipes.example/cb" }), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    refuse = true;
    await act(async () => {
      await queryClient.refetchQueries({ queryKey: ["apps", "request"] });
    });
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(result.current.error).toBeInstanceOf(ApiRequestError);
    // The old answer is still there, and nothing is loading, so only `isError` tells the screen not to show it.
    expect(result.current.data).toEqual({ id: ID, name: "Recipes", scopes: [] });
    expect(result.current.isFetching).toBe(false);
  });

  it("does not retry the client's real ApiRequestError", async () => {
    const request = vi.fn(async () => {
      throw new ApiRequestError({ status: 403, code: "FORBIDDEN", message: "No" });
    });
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: 3, retryDelay: 1 } } });
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={queryClient}>
        <ConnectedAppsProvider client={{ request } as unknown as ApiClient}>{children}</ConnectedAppsProvider>
      </QueryClientProvider>
    );
    const { result } = renderHook(() => useConnectedApps(), { wrapper });
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(request).toHaveBeenCalledTimes(1);
  });

  it("parses responses with the schema", async () => {
    const { client } = fakeClient(() => ({ nonsense: true }));
    const { wrapper } = setup(client);
    const { result } = renderHook(() => useConnectedApps(), { wrapper });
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
        <ConnectedAppsProvider client={{ request } as ApiClient}>{children}</ConnectedAppsProvider>
      </QueryClientProvider>
    );
    const a = renderHook(() => useConnectedApps(), { wrapper: wrap(refused) });
    await waitFor(() => expect(a.result.current.isError).toBe(true));
    expect(refused).toHaveBeenCalledTimes(1);
    expect(a.result.current.error).toBeInstanceOf(Refused);
    a.unmount();
    queryClient.clear();
    const b = renderHook(() => useConnectedApps(), { wrapper: wrap(unreachable) });
    await waitFor(() => expect(b.result.current.isError).toBe(true));
    expect(unreachable).toHaveBeenCalledTimes(2);
  });

  it("uses the new client when the prop changes", async () => {
    const first = fakeClient(() => ({ id: ID }));
    const second = fakeClient(() => ({ id: ID }));
    let current = first.client;
    const queryClient = new QueryClient();
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={queryClient}>
        <ConnectedAppsProvider client={current}>{children}</ConnectedAppsProvider>
      </QueryClientProvider>
    );
    const { result, rerender } = renderHook(() => useRemoveApp(), { wrapper });
    current = second.client;
    rerender();
    await act(async () => {
      await result.current.mutateAsync({ id: ID });
    });
    expect(first.calls).toHaveLength(0);
    expect(second.calls).toHaveLength(1);
  });
});

describe("mutations", () => {
  it.each(MUTATIONS)("$name sends the right method, path and body, then refetches both lists", async ({ hook, vars, method, path, body, response }) => {
    const { client, calls } = fakeClient(answering(response));
    const { wrapper } = setup(client);
    const { result } = renderHook(
      () => ({ registered: useRegisteredApps({ enabled: true }), connected: useConnectedApps(), mutation: loose(hook)() }),
      { wrapper },
    );
    await waitFor(() => expect(result.current.registered.isSuccess && result.current.connected.isSuccess).toBe(true));

    await act(async () => {
      await result.current.mutation.mutateAsync(vars as never);
    });

    expect(calls.filter((c) => c.method !== "GET")).toEqual([{ method, path, body }]);
    await waitFor(() => expect(listCalls(calls, "/v1/apps")).toHaveLength(2));
    await waitFor(() => expect(listCalls(calls, "/v1/apps/connected")).toHaveLength(2));
  });

  it("refetches both lists even when the mutation fails", async () => {
    const failure = new Error("half-finished");
    const { client, calls } = fakeClient((m, p) => {
      if (m === "GET") return answering(null)(m, p);
      throw failure;
    });
    const { wrapper } = setup(client);
    const { result } = renderHook(
      () => ({ registered: useRegisteredApps({ enabled: true }), connected: useConnectedApps(), allow: useAllowApp() }),
      { wrapper },
    );
    await waitFor(() => expect(result.current.registered.isSuccess && result.current.connected.isSuccess).toBe(true));
    await act(async () => {
      await expect(result.current.allow.mutateAsync({ id: ID })).rejects.toBe(failure);
    });
    await waitFor(() => expect(listCalls(calls, "/v1/apps")).toHaveLength(2));
    await waitFor(() => expect(listCalls(calls, "/v1/apps/connected")).toHaveLength(2));
    expect(result.current.allow.error).toBe(failure);
  });

  it("settles without waiting for the refetch, and a failed refetch does not fail the mutation", async () => {
    let gets = 0;
    const { client } = fakeClient(async (m) => {
      if (m !== "GET") return { id: ID };
      gets++;
      if (gets === 1) return { apps: [connected()] };
      await new Promise((resolve) => setTimeout(resolve, 200));
      throw new Error("list is down");
    });
    const { wrapper } = setup(client);
    const { result } = renderHook(() => ({ connected: useConnectedApps(), disconnect: useDisconnectApp() }), { wrapper });
    await waitFor(() => expect(result.current.connected.isSuccess).toBe(true));
    await act(async () => {
      await result.current.disconnect.mutateAsync({ id: ID });
    });
    await waitFor(() => expect(result.current.disconnect.isSuccess).toBe(true));
    expect(result.current.connected.isFetching).toBe(true);
    await waitFor(() => expect(result.current.connected.isFetching).toBe(false), { timeout: 2000 });
    expect(result.current.disconnect.isSuccess).toBe(true);
  });

  it("does not retry a failed mutation, and hands the client's error over unchanged", async () => {
    const failure = Object.assign(new Error("Nope"), { name: "ApiRequestError", status: 403 });
    const request = vi.fn(async (_method: string) => {
      throw failure;
    });
    const queryClient = new QueryClient({ defaultOptions: { mutations: { retry: 3, retryDelay: 1 } } });
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={queryClient}>
        <ConnectedAppsProvider client={{ request } as unknown as ApiClient}>{children}</ConnectedAppsProvider>
      </QueryClientProvider>
    );
    const { result } = renderHook(() => useRemoveApp(), { wrapper });
    await act(async () => {
      await expect(result.current.mutateAsync({ id: ID })).rejects.toBe(failure);
    });
    expect(request.mock.calls.filter(([m]) => m === "DELETE")).toHaveLength(1);
  });

  it("keeps no client secret in the query or mutation cache after reset() or unmount", async () => {
    const { client } = fakeClient(answering(registration));
    const { wrapper, queryClient } = setup(client);
    const { result } = renderHook(() => ({ registered: useRegisteredApps({ enabled: true }), register: useRegisterApp() }), { wrapper });
    await waitFor(() => expect(result.current.registered.isSuccess).toBe(true));
    await act(async () => {
      await result.current.register.mutateAsync(registerInput);
    });
    await waitFor(() => expect(result.current.register.data?.clientSecret).toBe(SECRET));
    await waitFor(() => expect(result.current.registered.isFetching).toBe(false));
    // Not in any query or key, even while the dialog still shows it.
    expect(JSON.stringify(queryClient.getQueryCache().getAll().map((q) => [q.queryKey, q.state.data]))).not.toContain(SECRET);

    act(() => result.current.register.reset());
    await waitFor(() => expect(result.current.register.data).toBeUndefined());
    expect(cachesAsText(queryClient)).not.toContain(SECRET);
    expect(queryClient.getMutationCache().getAll()).toHaveLength(0);

    // And on unmount without reset().
    const second = renderHook(() => loose(useRegisterApp)(), { wrapper });
    await act(async () => {
      await second.result.current.mutateAsync(registerInput as never);
    });
    expect(cachesAsText(queryClient)).toContain(SECRET); // the search can see a secret while a mutation holds it
    second.unmount();
    await waitFor(() => expect(queryClient.getMutationCache().getAll()).toHaveLength(0));
    expect(cachesAsText(queryClient)).not.toContain(SECRET);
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
    const { result } = renderHook(() => useRemoveApp(), { wrapper });
    act(() => result.current.mutate({ id: ID }));
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(result.current.isPaused).toBe(false);
    expect(request).toHaveBeenCalledTimes(1);

    act(() => onlineManager.setOnline(true));
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(request).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["useRegisteredApps", () => useRegisteredApps({ enabled: true })],
    ["useConnectedApps", () => useConnectedApps()],
    ["useAppRequest", () => useAppRequest({ clientId: "client-1", redirectUri: "https://recipes.example/cb" })],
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

describe("ConnectedAppsProvider", () => {
  it("throws a clear error outside ConnectedAppsProvider", () => {
    const queryClient = new QueryClient();
    const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(() => renderHook(() => useConnectedApps(), { wrapper })).toThrow(/ConnectedAppsProvider/);
    error.mockRestore();
  });
});
