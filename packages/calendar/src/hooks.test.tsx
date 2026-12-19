import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it } from "vitest";
import type { ApiClient } from "@maple/identity";
import type { AppointmentChangeContent } from "@maple/schema";
import {
  CalendarProvider,
  useAddAppointment,
  useAppointment,
  useAppointments,
  useCalendarPeople,
  useChangeAppointment,
  useHousehold,
  useSetHouseholdTimeZone,
} from "./index.js";

afterEach(cleanup);

const HOUSEHOLD = "0190a000-0000-7000-8000-0000000000a0";
const KID = "0190a000-0000-7000-8000-0000000000b1";
const APPOINTMENT = "0190a000-0000-7000-8000-0000000000c1";

const content: AppointmentChangeContent = {
  title: "Dentist",
  description: null,
  location: null,
  url: null,
  timing: { kind: "timed", start: "2026-12-18T15:30", end: null, timeZone: "America/Detroit" },
  status: "confirmed",
  memberIds: [KID],
};
const appointment = { ...content, id: APPOINTMENT, version: 2, extensions: {} };
const household = { id: HOUSEHOLD, name: "Placeholder", timeZone: "America/Detroit" };
const one = { appointment, members: [{ id: KID, displayName: "Kid A", removed: false }], savedBy: { name: null, appName: null } };

type Call = { method: string; path: string; body: unknown };

class ApiRequestError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ApiRequestError";
  }
}

function fakeClient(respond: (method: string, path: string) => unknown) {
  const calls: Call[] = [];
  const client: ApiClient = {
    async request(method, path, { schema, body }) {
      calls.push({ method, path, body });
      return schema.parse(await respond(method, path));
    },
  };
  return { client, calls };
}

const answers = (method: string, path: string): unknown => {
  if (path === "/v1/household") return household;
  if (path.startsWith("/v1/calendar/appointments?")) return { timeZone: "America/Detroit", appointments: [appointment], members: one.members };
  if (path === "/v1/calendar/people") return { members: [{ id: KID, displayName: "Kid A" }] };
  if (path.startsWith("/v1/calendar/appointments")) return method === "GET" || method === "PUT" || method === "POST" ? one : null;
  throw new Error(`No answer for ${method} ${path}`);
};

function setup(client: ApiClient) {
  // The app's default retries a failed query; a refusal must still not be retried.
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: 2, retryDelay: 0 } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>
      <CalendarProvider client={client}>{children}</CalendarProvider>
    </QueryClientProvider>
  );
  return { queryClient, wrapper };
}

describe("@maple/calendar hooks", () => {
  it("lists a range with from and to in the query", async () => {
    const { client, calls } = fakeClient(answers);
    const { wrapper } = setup(client);
    const { result } = renderHook(() => useAppointments({ from: "2026-12-16", to: "2027-01-05" }), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(calls).toEqual([{ method: "GET", path: "/v1/calendar/appointments?from=2026-12-16&to=2027-01-05", body: undefined }]);
    expect(result.current.data?.appointments).toEqual([appointment]);
    expect(result.current.data?.unreadable).toBe(false);
  });

  it("leaves out an appointment it can't read, and says so", async () => {
    const lost = { ...appointment, timing: { ...appointment.timing, timeZone: "Mars/Olympus_Mons" } };
    const { client } = fakeClient((method, path) =>
      path.startsWith("/v1/calendar/appointments?")
        ? { timeZone: "America/Detroit", appointments: [appointment, lost], members: one.members }
        : answers(method, path),
    );
    const { wrapper } = setup(client);
    const { result } = renderHook(() => useAppointments({ from: "2026-12-16", to: "2026-12-16" }), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data?.appointments).toEqual([appointment]);
    expect(result.current.data?.unreadable).toBe(true);
  });

  it("reads one appointment, the household and the people", async () => {
    const { client, calls } = fakeClient(answers);
    const { wrapper } = setup(client);
    const { result } = renderHook(() => [useAppointment(APPOINTMENT), useHousehold(), useCalendarPeople()] as const, { wrapper });
    await waitFor(() => expect(result.current.every((q) => q.isSuccess)).toBe(true));
    expect(calls.map((c) => c.path).sort()).toEqual([`/v1/calendar/appointments/${APPOINTMENT}`, "/v1/calendar/people", "/v1/household"]);
  });

  it.each([
    ["Mars/Olympus_Mons", true],
    ["America/Detroit", false],
    [null, false],
  ])("says when the household's zone isn't one this device knows: %s is %s", async (timeZone, timeZoneUnknown) => {
    const { client } = fakeClient(() => ({ ...household, timeZone }));
    const { wrapper } = setup(client);
    const { result } = renderHook(() => useHousehold(), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data).toEqual({ ...household, timeZone, timeZoneUnknown });
  });

  it("asks for no appointment when there is no id", async () => {
    const { client, calls } = fakeClient(answers);
    const { wrapper } = setup(client);
    const { result } = renderHook(() => [useAppointment(null), useHousehold()] as const, { wrapper });
    await waitFor(() => expect(result.current[1].isSuccess).toBe(true));
    expect(result.current[0].fetchStatus).toBe("idle");
    expect(calls.map((c) => c.path)).toEqual(["/v1/household"]);
  });

  it("a change PUTs to the appointment and refetches the calendar", async () => {
    const { client, calls } = fakeClient(answers);
    const { wrapper } = setup(client);
    const { result } = renderHook(
      () => ({ list: useAppointments({ from: "2026-12-16", to: "2026-12-16" }), change: useChangeAppointment() }),
      { wrapper },
    );
    await waitFor(() => expect(result.current.list.isSuccess).toBe(true));
    await act(() => result.current.change.mutateAsync({ id: "a/b", fromVersion: 2, content }));
    expect(calls).toContainEqual({ method: "PUT", path: "/v1/calendar/appointments/a%2Fb", body: { fromVersion: 2, content } });
    await waitFor(() => expect(calls.filter((c) => c.path.startsWith("/v1/calendar/appointments?"))).toHaveLength(2));
  });

  it("an add POSTs the content and refetches the calendar", async () => {
    const { client, calls } = fakeClient(answers);
    const { wrapper } = setup(client);
    const { result } = renderHook(
      () => ({ list: useAppointments({ from: "2026-12-16", to: "2026-12-16" }), add: useAddAppointment() }),
      { wrapper },
    );
    await waitFor(() => expect(result.current.list.isSuccess).toBe(true));
    const added = await act(() => result.current.add.mutateAsync({ ...content, extensions: {} }));
    expect(added).toEqual(one);
    expect(calls).toContainEqual({ method: "POST", path: "/v1/calendar/appointments", body: { ...content, extensions: {} } });
    await waitFor(() => expect(calls.filter((c) => c.path.startsWith("/v1/calendar/appointments?"))).toHaveLength(2));
  });

  it("setting the zone refetches the household and the calendar", async () => {
    const { client, calls } = fakeClient(answers);
    const { wrapper } = setup(client);
    const { result } = renderHook(
      () => ({
        household: useHousehold(),
        list: useAppointments({ from: "2026-12-16", to: "2026-12-16" }),
        setZone: useSetHouseholdTimeZone(),
      }),
      { wrapper },
    );
    await waitFor(() => expect(result.current.household.isSuccess && result.current.list.isSuccess).toBe(true));
    await act(() => result.current.setZone.mutateAsync({ timeZone: "America/Chicago" }));
    expect(calls).toContainEqual({ method: "PATCH", path: "/v1/household", body: { timeZone: "America/Chicago" } });
    await waitFor(() => {
      expect(calls.filter((c) => c.method === "GET" && c.path === "/v1/household")).toHaveLength(2);
      expect(calls.filter((c) => c.path.startsWith("/v1/calendar/appointments?"))).toHaveLength(2);
    });
  });

  it("a refusal is not retried", async () => {
    const { client, calls } = fakeClient(() => {
      throw new ApiRequestError("You do not have permission to do that.");
    });
    const { wrapper } = setup(client);
    const { result } = renderHook(() => useCalendarPeople(), { wrapper });
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(calls).toHaveLength(1);
  });

  it("a mutation is never retried", async () => {
    const { client, calls } = fakeClient(() => {
      throw new Error("Network down");
    });
    const { wrapper } = setup(client);
    const { result } = renderHook(() => useAddAppointment(), { wrapper });
    await act(() => result.current.mutateAsync({ ...content, extensions: {} }).catch(() => {}));
    expect(calls.filter((c) => c.method === "POST")).toHaveLength(1);
  });

  it("hooks outside the provider throw", () => {
    const queryClient = new QueryClient();
    const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
    expect(() => renderHook(() => useHousehold(), { wrapper })).toThrow("Calendar hooks must be used inside <CalendarProvider>.");
  });

  it("the package imports nothing browser-only", () => {
    const dir = import.meta.dirname;
    const sources = readdirSync(dir).filter((name) => /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name));
    expect(sources.length).toBeGreaterThan(0);
    for (const name of sources) {
      expect(readFileSync(path.join(dir, name), "utf8"), name).not.toMatch(/@chakra-ui|@tanstack\/react-router|\bwindow\.|\bdocument\./);
    }
  });
});
