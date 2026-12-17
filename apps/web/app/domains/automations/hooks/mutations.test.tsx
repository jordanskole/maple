// @vitest-environment jsdom
import { AutomationsProvider } from "@maple/automations";
import type { ApiClient } from "@maple/identity";
import type { SaveAutomationRequest } from "@maple/schema";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { toaster } from "~/lib/toaster";
import { useSaveAutomation } from "./mutations";

afterEach(cleanup);

const request: SaveAutomationRequest = { name: "x", config: {} };
const automation = {
  id: "0190a000-0000-7000-8000-0000000000d1",
  name: "x",
  enabled: true,
  version: 1,
  config: { trigger: { eventType: "Schedule.Time.Fired" }, actions: [{ order: 0, action: { type: "wait" } }] },
};

function setup(open: () => Promise<void>) {
  const save = vi.fn(() => ({ automation, switchOnError: null }));
  const client: ApiClient = {
    async request(_method, _path, { schema }) {
      return schema.parse(save());
    },
  };
  const { result } = renderHook(() => useSaveAutomation(open), {
    wrapper: ({ children }) => (
      <QueryClientProvider client={new QueryClient()}>
        <AutomationsProvider client={client}>{children}</AutomationsProvider>
      </QueryClientProvider>
    ),
  });
  return { save, result };
}

it("saves once, even if Save is clicked again while the saved automation's page is opening", async () => {
  let opened = () => {};
  const open = vi.fn(() => new Promise<void>((resolve) => (opened = resolve)));
  const { save, result } = setup(open);
  act(() => result.current.send(request));
  await waitFor(() => expect(open).toHaveBeenCalled());
  await act(() => new Promise((resolve) => setTimeout(resolve, 20)));

  act(() => result.current.send(request));
  await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
  expect(save).toHaveBeenCalledTimes(1);
  expect(result.current.isPending).toBe(true);

  await act(async () => opened());
  await waitFor(() => expect(result.current.isPending).toBe(false));
});

it("says it was saved when only its page couldn't be opened, so nobody saves it twice", async () => {
  const toast = vi.spyOn(toaster, "create").mockReturnValue("");
  const { result } = setup(() => Promise.reject(new Error("no such route")));
  act(() => result.current.send(request));
  await waitFor(() => expect(toast).toHaveBeenCalled());
  expect(toast.mock.calls).toEqual([[{ type: "warning", title: "x", description: "Saved, but its page didn't open. You'll find it under Automations." }]]);
  toast.mockRestore();
});
