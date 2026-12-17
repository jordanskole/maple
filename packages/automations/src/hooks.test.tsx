import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it } from "vitest";
import type { ApiClient } from "@maple/identity";
import type { AutomationRun } from "@maple/schema";
import {
  AUTOMATIONS_KEY,
  AutomationsProvider,
  automationKey,
  useAutomation,
  useAutomations,
  useRunNow,
  useRuns,
  useSaveAutomation,
  useSetEnabled,
} from "./index.js";
import { refreshAfter } from "./queries.js";

afterEach(cleanup);

const ID = "0190a000-0000-7000-8000-0000000000d1";
const RUN = "0190a000-0000-7000-8000-0000000000e1";

const detail = {
  id: ID,
  name: "Morning weather",
  enabled: true,
  version: 1,
  config: { trigger: { eventType: "Schedule.Time.Fired" }, actions: [{ order: 0, action: { type: "wait", durationMs: 60_000 } }] },
};
const summary = { id: ID, name: "Morning weather", enabled: true, lastRun: null };
const run = (status: AutomationRun["status"], startedAt: string): AutomationRun => ({
  id: RUN,
  status,
  startedAt,
  finishedAt: null,
  error: null,
  trigger: { type: "Schedule.Time.Fired", data: {} },
  actions: [],
});

type Call = { method: string; path: string; body: Parameters<ApiClient["request"]>[2]["body"] };

class ApiRequestError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ApiRequestError";
  }
}

type Answer = object | null | Error;

function fakeClient(respond: (method: string, path: string) => Answer = answers) {
  const calls: Call[] = [];
  const client: ApiClient = {
    async request(method, path, { schema, body }) {
      calls.push({ method, path, body });
      const answer = respond(method, path);
      if (answer instanceof Error) throw answer;
      return schema.parse(answer);
    },
  };
  return { client, calls };
}

function answers(method: string, path: string): Answer {
  if (path === "/v1/automations") return method === "GET" ? [summary] : { automation: detail, switchOnError: null };
  if (path.endsWith("/runs")) return method === "GET" ? [] : {};
  if (method === "PATCH") return { ...detail, enabled: false };
  return detail;
}

function setup(client: ApiClient, queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })) {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>
      <AutomationsProvider client={client}>{children}</AutomationsProvider>
    </QueryClientProvider>
  );
  return { wrapper, queryClient };
}

describe("@maple/automations hooks", () => {
  it("lists automations, reads one and its runs", async () => {
    const { client, calls } = fakeClient();
    const { wrapper } = setup(client);
    const { result } = renderHook(() => ({ list: useAutomations(), one: useAutomation(ID), runs: useRuns(ID).runs }), { wrapper });
    await waitFor(() => expect(result.current.runs.isSuccess && result.current.one.isSuccess && result.current.list.isSuccess).toBe(true));
    expect(result.current.list.data).toEqual([summary]);
    expect(result.current.one.data?.name).toBe("Morning weather");
    expect(calls.map(({ method, path }) => `${method} ${path}`).sort()).toEqual([
      "GET /v1/automations",
      `GET /v1/automations/${ID}`,
      `GET /v1/automations/${ID}/runs`,
    ]);
  });

  it("encodes the id in paths", async () => {
    const { client, calls } = fakeClient();
    const { wrapper } = setup(client);
    renderHook(() => useAutomation("a/b"), { wrapper });
    await waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0]!.path).toBe("/v1/automations/a%2Fb");
  });

  it("switching PATCHes enabled and shows the answer before the refetch", async () => {
    const { client, calls } = fakeClient();
    const { wrapper, queryClient } = setup(client);
    const { result } = renderHook(() => useSetEnabled(ID), { wrapper });
    await act(() => result.current.mutateAsync(false));
    expect(calls[0]).toEqual({ method: "PATCH", path: `/v1/automations/${ID}`, body: { enabled: false } });
    expect(queryClient.getQueryData(automationKey(ID))).toEqual({ ...detail, enabled: false });
  });

  it("run now POSTs to the runs and refetches automations", async () => {
    const { client, calls } = fakeClient();
    const { wrapper, queryClient } = setup(client);
    queryClient.setQueryData(AUTOMATIONS_KEY, [summary]);
    const { result } = renderHook(() => useRunNow(ID), { wrapper });
    await act(() => result.current.mutateAsync());
    expect(calls[0]).toMatchObject({ method: "POST", path: `/v1/automations/${ID}/runs` });
    expect(queryClient.getQueryState(AUTOMATIONS_KEY)?.isInvalidated).toBe(true);
  });

  it("saving POSTs the request and waits for the caller's onSuccess", async () => {
    const { client, calls } = fakeClient();
    const { wrapper } = setup(client);
    let opened = () => {};
    const onSuccess = () => new Promise<void>((resolve) => (opened = resolve));
    const { result } = renderHook(() => useSaveAutomation({ onSuccess }), { wrapper });
    act(() => result.current.mutate({ name: "Morning weather", config: detail.config }));
    await waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0]).toEqual({ method: "POST", path: "/v1/automations", body: { name: "Morning weather", config: detail.config } });
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
    expect(result.current.isPending).toBe(true);
    await act(async () => opened());
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
  });

  it("refreshAfter: every 3 s while watching or a recent run is running, 30 s for an old running run, else false", () => {
    const now = Date.now();
    const ago = (ms: number) => new Date(now - ms).toISOString();
    expect(refreshAfter([], true)).toBe(3000);
    expect(refreshAfter([run("running", ago(60_000))], false)).toBe(3000);
    expect(refreshAfter([run("running", ago(11 * 60_000))], false)).toBe(30_000);
    expect(refreshAfter([run("done", ago(60_000))], false)).toBe(false);
    expect(refreshAfter([], false)).toBe(false);
  });

  it("a refusal is not retried", async () => {
    const { client, calls } = fakeClient(() => new ApiRequestError("Not allowed"));
    const { wrapper } = setup(client, new QueryClient({ defaultOptions: { queries: { retry: 2, retryDelay: 0 } } }));
    const { result } = renderHook(() => useAutomations(), { wrapper });
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(calls).toHaveLength(1);
  });

  it("a dropped connection follows the app's retry default", async () => {
    const { client, calls } = fakeClient(() => new Error("Failed to fetch"));
    const { wrapper } = setup(client, new QueryClient({ defaultOptions: { queries: { retry: 1, retryDelay: 0 } } }));
    const { result } = renderHook(() => useAutomations(), { wrapper });
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(calls).toHaveLength(2);
  });

  it("a mutation is never retried", async () => {
    const { client, calls } = fakeClient(() => new Error("Failed to fetch"));
    const { wrapper } = setup(client, new QueryClient({ defaultOptions: { mutations: { retry: 3, retryDelay: 0 } } }));
    const { result } = renderHook(() => useRunNow(ID), { wrapper });
    await act(() => result.current.mutateAsync().catch(() => {}));
    expect(calls).toHaveLength(1);
  });

  it("uses a new client after the provider's client changes", async () => {
    const first = fakeClient();
    const second = fakeClient();
    const queryClient = new QueryClient();
    let client = first.client;
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={queryClient}>
        <AutomationsProvider client={client}>{children}</AutomationsProvider>
      </QueryClientProvider>
    );
    const { result, rerender } = renderHook(() => useRunNow(ID), { wrapper });
    client = second.client;
    rerender();
    await act(() => result.current.mutateAsync());
    expect(first.calls).toHaveLength(0);
    expect(second.calls).toHaveLength(1);
  });

  it("hooks outside the provider throw", () => {
    const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>;
    expect(() => renderHook(() => useAutomations(), { wrapper })).toThrow("Automations hooks must be used inside <AutomationsProvider>.");
  });

  it("the package imports nothing browser-only", () => {
    const dir = import.meta.dirname;
    const sources = readdirSync(dir).filter((name) => /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name));
    expect(sources.length).toBeGreaterThan(0);
    for (const name of sources) {
      expect(readFileSync(path.join(dir, name), "utf8"), name).not.toMatch(/@chakra-ui|@tanstack\/react-router|\bwindow\.|\bdocument\.|toaster/);
    }
  });
});
