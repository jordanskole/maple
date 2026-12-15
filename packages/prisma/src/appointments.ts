import {
  AppointmentContentSchema,
  CalendarEventSchema,
  timingDates,
  type AppointmentContent,
  type CalendarEvent,
} from "@maple/schema";
import { Prisma, type PrismaClient } from "./generated/client.js";

/** Someone saved a newer version of the appointment first: read it again and redo the change on that. */
export class AppointmentConflict extends Error {
  constructor() {
    super("This appointment changed since it was read");
    this.name = "AppointmentConflict";
  }
}

/** The household has no time zone yet, so it can hold no appointments until it says which. */
export class HouseholdNeedsTimeZone extends Error {
  constructor() {
    super("Choose the household's time zone before adding to its calendar");
    this.name = "HouseholdNeedsTimeZone";
  }
}

export type SaveAppointment = {
  householdId: string;
  /** The principal (a member or an agent) saving it. */
  createdById: string;
  content: AppointmentContent;
  changeNote?: string;
  /** Leave out to add one. To change one, say which version the change was made from. */
  change?: { id: string; fromVersion: number };
};

const withMembers = { members: { select: { memberId: true } } } as const;
type VersionRow = Prisma.AppointmentVersionGetPayload<{ include: typeof withMembers }>;

/** A stored version, read back through the schema. Throws if it does not parse. */
function toCalendarEvent(row: VersionRow): CalendarEvent {
  return CalendarEventSchema.parse({
    id: row.appointmentId,
    version: row.version,
    title: row.title,
    description: row.description,
    location: row.location,
    url: row.url,
    timing: row.timing,
    status: row.status,
    memberIds: row.members.map((m) => m.memberId).sort(),
    extensions: row.extensions,
  });
}

const asDate = (local: string) => new Date(`${local}T00:00:00Z`);

/**
 * Add an appointment, or change one by writing its next version. `becameConfirmed`
 * is true when this version is confirmed and the one before it, if any, was not:
 * the caller emits `Calendar.Event.Confirmed` then. The caller checks permissions.
 *
 * Throws `HouseholdNeedsTimeZone` for a household with no zone, `AppointmentConflict`
 * when the change was made from a version that is no longer the latest, and an
 * `Error` for content that does not parse or an id from another household. Nothing
 * is written when it throws.
 */
export async function saveAppointment(
  prisma: PrismaClient,
  input: SaveAppointment,
): Promise<{ appointment: CalendarEvent; becameConfirmed: boolean }> {
  const content = AppointmentContentSchema.parse(input.content);
  const memberIds = [...new Set(content.memberIds)];
  const dates = timingDates(content.timing);
  const { householdId, change } = input;

  try {
    return await prisma.$transaction(async (tx) => {
      const household = await tx.household.findUnique({ where: { id: householdId } });
      if (!household) throw new Error(`There is no household ${householdId}`);
      if (household.timeZone === null) throw new HouseholdNeedsTimeZone();

      const creator = await tx.principal.count({ where: { id: input.createdById, householdId } });
      if (creator === 0) throw new Error("Whoever saves an appointment must be in its household");
      const members = await tx.member.count({ where: { id: { in: memberIds }, householdId } });
      if (members !== memberIds.length) throw new Error("Everyone an appointment is about must be in its household");

      let appointmentId: string;
      let previousStatus: string | null = null;
      let version = 1;
      if (change) {
        // Changes to one appointment take turns, so each compares against the latest version.
        const locked = await tx.$queryRaw<{ id: string }[]>`
          SELECT "id" FROM "Appointment" WHERE "id" = ${change.id}::uuid AND "householdId" = ${householdId}::uuid FOR UPDATE`;
        if (locked.length === 0) throw new Error(`There is no appointment ${change.id} in this household`);
        const latest = await tx.appointmentVersion.findFirstOrThrow({
          where: { appointmentId: change.id },
          orderBy: { version: "desc" },
        });
        if (latest.version !== change.fromVersion) throw new AppointmentConflict();
        appointmentId = change.id;
        previousStatus = latest.status;
        version = latest.version + 1;
      } else {
        appointmentId = (await tx.appointment.create({ data: { householdId } })).id;
      }

      const row = await tx.appointmentVersion.create({
        data: {
          appointmentId,
          version,
          title: content.title,
          description: content.description,
          location: content.location,
          url: content.url,
          status: content.status,
          timing: content.timing,
          startDate: asDate(dates.start),
          endDate: asDate(dates.end),
          extensions: content.extensions,
          createdById: input.createdById,
          changeNote: input.changeNote ?? null,
          members: { create: memberIds.map((memberId) => ({ memberId })) },
        },
        include: withMembers,
      });
      return {
        appointment: toCalendarEvent(row),
        becameConfirmed: content.status === "confirmed" && previousStatus !== "confirmed",
      };
    });
  } catch (error) {
    // The unique (appointment, version) index is the backstop if two changes ever got past the lock.
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") throw new AppointmentConflict();
    throw error;
  }
}

/** An appointment's current version, or null when the household has no such appointment. */
export async function findAppointment(prisma: PrismaClient, householdId: string, id: string): Promise<CalendarEvent | null> {
  const row = await prisma.appointmentVersion.findFirst({
    where: { appointmentId: id, appointment: { householdId } },
    orderBy: { version: "desc" },
    include: withMembers,
  });
  return row ? toCalendarEvent(row) : null;
}
