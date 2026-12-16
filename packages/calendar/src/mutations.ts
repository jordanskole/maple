import {
  AppointmentResponseSchema,
  HouseholdResponseSchema,
  type AppointmentChangeContent,
  type AppointmentContent,
  type AppointmentResponse,
  type HouseholdResponse,
  type SetHouseholdTimeZoneRequest,
} from "@maple/schema";
import { useMutation, useQueryClient, type UseMutationResult } from "@tanstack/react-query";
import type { ZodType } from "zod";
import { useCalendarClient } from "./context.js";
import { appointmentPath, CALENDAR_KEY, HOUSEHOLD_KEY } from "./queries.js";

type Send<B> = { method: "POST" | "PUT" | "PATCH"; path: string; body: B };

/**
 * One mutation. Never retried and not optimistic. In `onSettled`, success or failure, it starts refetching `refresh`
 * (a failed save may still have worked) without waiting, so a slow list can't hold a dialog open or fail the save.
 */
function useCalendarMutation<V, B, R>(
  schema: ZodType<R>,
  toRequest: (variables: V) => Send<B>,
  refresh: readonly (readonly string[])[],
): UseMutationResult<R, Error, V> {
  const client = useCalendarClient();
  const queryClient = useQueryClient();
  return useMutation<R, Error, V>({
    mutationFn: (variables) => {
      const { method, path, body } = toRequest(variables);
      return client.request(method, path, { schema, body });
    },
    retry: false,
    // By default a mutation made offline waits, and is sent when the connection returns, long after the person gave up.
    networkMode: "always",
    onSettled: () => {
      for (const queryKey of refresh) void queryClient.invalidateQueries({ queryKey }).catch(() => {});
    },
  });
}

/** Sets the household's zone; the household and the calendar load again. */
export function useSetHouseholdTimeZone() {
  return useCalendarMutation<SetHouseholdTimeZoneRequest, SetHouseholdTimeZoneRequest, HouseholdResponse>(
    HouseholdResponseSchema,
    (body) => ({ method: "PATCH", path: "/v1/household", body }),
    [HOUSEHOLD_KEY, CALENDAR_KEY],
  );
}

/** Adds an appointment. */
export function useAddAppointment() {
  return useCalendarMutation<AppointmentContent, AppointmentContent, AppointmentResponse>(
    AppointmentResponseSchema,
    (body) => ({ method: "POST", path: "/v1/calendar/appointments", body }),
    [CALENDAR_KEY],
  );
}

/** Writes an appointment's next version, made from `fromVersion`. Cancelling is a change to `status: "cancelled"`. */
export function useChangeAppointment() {
  type Change = { id: string; fromVersion: number; content: AppointmentChangeContent };
  return useCalendarMutation<Change, Omit<Change, "id">, AppointmentResponse>(
    AppointmentResponseSchema,
    ({ id, ...body }) => ({ method: "PUT", path: appointmentPath(id), body }),
    [CALENDAR_KEY],
  );
}
