import {
  AppointmentConflict,
  AppointmentMembersRefused,
  AppointmentNotFound,
  appointmentSavedBy,
  calendarMembers,
  currentMembers,
  findAppointment,
  findHousehold,
  HouseholdNeedsTimeZone,
  listAppointments,
  saveAppointment,
  type PrismaClient,
} from "@maple/prisma";
import {
  addDays,
  agendaWindow,
  type Appointment,
  type AppointmentContent,
  type AppointmentListResponse,
  type AppointmentResponse,
  type CalendarPeopleResponse,
  type ChangeAppointmentRequest,
  type ListAppointmentsQuery,
} from "@maple/schema";
import { z } from "zod";
import type { Caller } from "../shared/caller.js";
import { ApiError } from "../shared/errors.js";

const CONFLICT_MESSAGE = "Someone changed this appointment while you were editing it.";
const notFound = () => new ApiError("NOT_FOUND", "There is no such appointment.");

/** The named refusals of `saveAppointment`, as the API's errors. Anything else goes on as it is. */
function refusal(error: Error): Error {
  if (error instanceof AppointmentConflict) return new ApiError("CONFLICT", CONFLICT_MESSAGE);
  if (error instanceof HouseholdNeedsTimeZone) return new ApiError("CONFLICT", error.message);
  if (error instanceof AppointmentNotFound) return notFound();
  if (error instanceof AppointmentMembersRefused)
    return new ApiError("VALIDATION_ERROR", "The request is not valid.", [
      { path: "memberIds", message: "Choose people who are in the household" },
    ]);
  return error;
}

async function withMembers(
  prisma: PrismaClient,
  householdId: string,
  appointment: Appointment,
): Promise<AppointmentResponse> {
  // Who saved the version shown, not whichever version is latest by the time this is read.
  const [members, savedBy] = await Promise.all([
    calendarMembers(prisma, householdId, appointment.memberIds),
    appointmentSavedBy(prisma, appointment.id, appointment.version),
  ]);
  return { appointment, members, savedBy };
}

/** Confirmed and tentative appointments on `from` to `to` of the household's clock, with the people they name. */
export async function listCalendar(
  prisma: PrismaClient,
  caller: Caller,
  range: ListAppointmentsQuery,
): Promise<AppointmentListResponse> {
  const timeZone = (await findHousehold(prisma, caller.householdId))?.timeZone ?? null;
  if (timeZone === null) return { timeZone: null, appointments: [], members: [] };
  // Listed by each appointment's own-zone dates, then cut on the household's clock. Zones are up to 26 hours apart
  // (UTC-12 to UTC+14), so an appointment's own date can be two days off the household's: two days either side.
  const nearby = await listAppointments(prisma, caller.householdId, {
    from: addDays(range.from, -2),
    to: addDays(range.to, 2),
    statuses: ["confirmed", "tentative"],
  });
  const appointments = agendaWindow(nearby, timeZone, range);
  const ids = [...new Set(appointments.flatMap((a) => a.memberIds))];
  return { timeZone, appointments, members: await calendarMembers(prisma, caller.householdId, ids) };
}

/** One appointment's latest version, or a 404 when the household has none by that id. */
export async function readAppointment(prisma: PrismaClient, caller: Caller, id: string): Promise<AppointmentResponse> {
  if (!z.uuid().safeParse(id).success) throw notFound();
  const appointment = await findAppointment(prisma, caller.householdId, id);
  if (!appointment) throw notFound();
  return withMembers(prisma, caller.householdId, appointment);
}

/** Adds an appointment, made by the caller, and by the app they used when it was one. */
export async function addAppointment(
  prisma: PrismaClient,
  caller: Caller,
  content: AppointmentContent,
): Promise<AppointmentResponse> {
  try {
    // `becameConfirmed` is ignored: Calendar.Appointment.Confirmed waits for the outbox (calendar screen spec, non-goals).
    const { appointment } = await saveAppointment(prisma, {
      householdId: caller.householdId,
      createdById: caller.id,
      appId: caller.app?.id,
      content,
    });
    return await withMembers(prisma, caller.householdId, appointment);
  } catch (error) {
    throw error instanceof Error ? refusal(error) : error;
  }
}

/** Writes the appointment's next version from `fromVersion`, keeping its stored extensions. */
export async function changeAppointment(
  prisma: PrismaClient,
  caller: Caller,
  id: string,
  { fromVersion, content }: ChangeAppointmentRequest,
): Promise<AppointmentResponse> {
  try {
    // `becameConfirmed` is ignored: Calendar.Appointment.Confirmed waits for the outbox (calendar screen spec, non-goals).
    const { appointment } = await saveAppointment(prisma, {
      householdId: caller.householdId,
      createdById: caller.id,
      appId: caller.app?.id,
      // The browser can't round-trip extensions (unknown keys are dropped), so the stored ones are kept.
      content: { ...content, extensions: {} },
      change: { id, fromVersion, keepExtensions: true },
    });
    return await withMembers(prisma, caller.householdId, appointment);
  } catch (error) {
    throw error instanceof Error ? refusal(error) : error;
  }
}

/** The household's current people: who an appointment can be about. Display names only. */
export async function calendarPeople(prisma: PrismaClient, caller: Caller): Promise<CalendarPeopleResponse> {
  return { members: await currentMembers(prisma, caller.householdId) };
}
