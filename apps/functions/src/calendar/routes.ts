import type { PrismaClient } from "@maple/prisma";
import {
  ChangeAppointmentRequestSchema,
  CreateAppointmentRequestSchema,
  ListAppointmentsQuerySchema,
  PERMISSIONS,
  type FieldErrors,
  type ListAppointmentsQuery,
} from "@maple/schema";
import type { Context } from "hono";
import { targetId, type ApiRoute } from "../shared/api.js";
import { readBody } from "../shared/body.js";
import type { AppEnv } from "../shared/caller.js";
import { ApiError } from "../shared/errors.js";
import { addAppointment, calendarPeople, changeAppointment, listCalendar, readAppointment } from "./calendar.js";

export type CalendarDeps = { prisma: PrismaClient };

const READ = [PERMISSIONS.READ_CALENDAR_HOUSEHOLD] as const;
const UPDATE = [PERMISSIONS.UPDATE_CALENDAR_HOUSEHOLD] as const;

/** `?from&to`, checked like a body: a bad one is a 400 naming the field. */
function listQuery(c: Context<AppEnv>): ListAppointmentsQuery {
  const result = ListAppointmentsQuerySchema.safeParse({ from: c.req.query("from"), to: c.req.query("to") });
  if (result.success) return result.data;
  const details: FieldErrors = result.error.issues.map((issue) => ({
    path: issue.path.join("."),
    message: issue.message,
  }));
  throw new ApiError("VALIDATION_ERROR", "The request is not valid.", details);
}

/** The household's calendar. Anyone who can read it lists it; adding and changing take the write permission. */
export const CALENDAR_ROUTES: ApiRoute<CalendarDeps>[] = [
  {
    method: "GET",
    path: "/v1/calendar/appointments",
    guard: READ,
    handler: async (c, deps) => c.json(await listCalendar(deps.prisma, c.get("caller"), listQuery(c))),
  },
  {
    method: "GET",
    path: "/v1/calendar/appointments/:id",
    guard: READ,
    handler: async (c, deps) => c.json(await readAppointment(deps.prisma, c.get("caller"), targetId(c))),
  },
  {
    method: "POST",
    path: "/v1/calendar/appointments",
    guard: UPDATE,
    handler: async (c, deps) => {
      const content = await readBody(c, CreateAppointmentRequestSchema);
      return c.json(await addAppointment(deps.prisma, c.get("caller"), content), 201);
    },
  },
  {
    method: "PUT",
    path: "/v1/calendar/appointments/:id",
    guard: UPDATE,
    handler: async (c, deps) => {
      const change = await readBody(c, ChangeAppointmentRequestSchema);
      return c.json(await changeAppointment(deps.prisma, c.get("caller"), targetId(c), change));
    },
  },
  {
    method: "GET",
    path: "/v1/calendar/people",
    guard: UPDATE,
    handler: async (c, deps) => c.json(await calendarPeople(deps.prisma, c.get("caller"))),
  },
];
