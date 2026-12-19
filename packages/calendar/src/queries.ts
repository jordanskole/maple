import {
  AppointmentListReadSchema,
  AppointmentResponseSchema,
  CalendarPeopleResponseSchema,
  HouseholdResponseSchema,
  isTimeZone,
  type AppointmentListRead,
  type AppointmentResponse,
  type CalendarPeopleResponse,
  type HouseholdResponse,
} from "@maple/schema";
import { skipToken, useQuery, useQueryClient, type QueryClient, type UseQueryResult } from "@tanstack/react-query";
import { useCalendarClient } from "./context.js";

export const HOUSEHOLD_KEY = ["household"] as const;
export const CALENDAR_KEY = ["calendar"] as const;

export const appointmentPath = (id: string) => `/v1/calendar/appointments/${encodeURIComponent(id)}`;

/**
 * Try even when the device says it is offline, so being offline is an error with a Retry, not an endless wait. That
 * turns `refetchOnReconnect` off by default, so it is set again.
 */
export const CONNECTION = { networkMode: "always", refetchOnReconnect: true } as const;

/**
 * The API answered with an error body, whatever its status (a 401, 403 or 409 won't change on its own, and a 5xx the
 * API reports isn't retried either). Matched by name: this package imports only types from the client's, and
 * `@maple/identity` has a test that pins the name.
 */
const isRefusal = (error: Error) => error.name === "ApiRequestError";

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

/** The household, and whether its zone is one this device's time zone data lacks. */
export type HouseholdRead = HouseholdResponse & { timeZoneUnknown: boolean };

const asHousehold = (household: HouseholdResponse): HouseholdRead => ({
  ...household,
  timeZoneUnknown: household.timeZone !== null && !isTimeZone(household.timeZone),
});

/**
 * The caller's household. `timeZone` null means it must be chosen before the calendar holds anything.
 * `timeZoneUnknown` means there is one, but this device doesn't know it: `Intl` would throw, so don't work out
 * times with it, and don't offer to choose another, which would replace the right one for everyone.
 */
export function useHousehold(): UseQueryResult<HouseholdRead> {
  const client = useCalendarClient();
  const queryClient = useQueryClient();
  return useQuery({
    ...CONNECTION,
    queryKey: HOUSEHOLD_KEY,
    queryFn: () => client.request("GET", "/v1/household", { schema: HouseholdResponseSchema }),
    select: asHousehold,
    retry: retryPolicy(queryClient),
  });
}

/** Confirmed and tentative appointments on `from` to `to` (inclusive) of the household's clock. */
export function useAppointments({ from, to }: { from: string; to: string }): UseQueryResult<AppointmentListRead> {
  const client = useCalendarClient();
  const queryClient = useQueryClient();
  const query = new URLSearchParams({ from, to });
  return useQuery({
    ...CONNECTION,
    queryKey: [...CALENDAR_KEY, "appointments", from, to],
    queryFn: () => client.request("GET", `/v1/calendar/appointments?${query}`, { schema: AppointmentListReadSchema }),
    retry: retryPolicy(queryClient),
  });
}

/** One appointment's latest version, with the people it names. Null asks for nothing, as when adding one. */
export function useAppointment(id: string | null): UseQueryResult<AppointmentResponse> {
  const client = useCalendarClient();
  const queryClient = useQueryClient();
  return useQuery({
    ...CONNECTION,
    queryKey: [...CALENDAR_KEY, "appointment", id],
    // A form adding a new appointment has no id yet, so it asks for nothing.
    queryFn: id === null ? skipToken : () => client.request("GET", appointmentPath(id), { schema: AppointmentResponseSchema }),
    retry: retryPolicy(queryClient),
  });
}

/** The household's current people, for choosing who an appointment is about. Needs the calendar's write permission. */
export function useCalendarPeople(): UseQueryResult<CalendarPeopleResponse> {
  const client = useCalendarClient();
  const queryClient = useQueryClient();
  return useQuery({
    ...CONNECTION,
    queryKey: [...CALENDAR_KEY, "people"],
    queryFn: () => client.request("GET", "/v1/calendar/people", { schema: CalendarPeopleResponseSchema }),
    retry: retryPolicy(queryClient),
  });
}
