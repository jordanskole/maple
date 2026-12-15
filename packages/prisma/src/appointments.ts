import {
  AppointmentContentSchema,
  AppointmentSchema,
  timingDates,
  storedTimeZone,
  toUtcRange,
  type AppointmentContent,
  type AppointmentStatus,
  type Appointment,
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
function toAppointment(row: VersionRow): Appointment {
  return AppointmentSchema.parse({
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
 * the caller emits `Calendar.Appointment.Confirmed` then. The caller checks permissions.
 *
 * Throws `HouseholdNeedsTimeZone` for a household with no zone, `AppointmentConflict`
 * when the change was made from a version that is no longer the latest, and an
 * `Error` for content that does not parse or an id from another household. Nothing
 * is written when it throws.
 */
export async function saveAppointment(
  prisma: PrismaClient,
  input: SaveAppointment,
): Promise<{ appointment: Appointment; becameConfirmed: boolean }> {
  const content = AppointmentContentSchema.parse(input.content);
  const { memberIds } = content; // the schema refuses a member listed twice
  const dates = timingDates(content.timing);
  const { householdId, change } = input;

  try {
    return await prisma.$transaction(async (tx) => {
      const household = await tx.household.findUnique({ where: { id: householdId } });
      if (!household) throw new Error(`There is no household ${householdId}`);
      if (storedTimeZone(household.timeZone) === null) throw new HouseholdNeedsTimeZone();

      const creator = await tx.principal.count({ where: { id: input.createdById, householdId } });
      if (creator === 0) throw new Error("Whoever saves an appointment must be in its household");
      const members = await tx.member.count({ where: { id: { in: memberIds }, householdId } });
      if (members !== memberIds.length) throw new Error("Everyone an appointment is about must be in its household");

      let appointmentId: string;
      let previousStatus: AppointmentStatus | null = null;
      let version = 1;
      if (change) {
        // An id that is not a UUID names no appointment; Postgres would only say it can't cast it.
        if (!AppointmentSchema.shape.id.safeParse(change.id).success) throw new Error(`There is no appointment ${change.id} in this household`);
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
        appointment: toAppointment(row),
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
export async function findAppointment(prisma: PrismaClient, householdId: string, id: string): Promise<Appointment | null> {
  const row = await prisma.appointmentVersion.findFirst({
    where: { appointmentId: id, appointment: { householdId } },
    orderBy: { version: "desc" },
    include: withMembers,
  });
  return row ? toAppointment(row) : null;
}

const KIND_ORDER = { allDay: 0, timeTbd: 1, timed: 2 } as const;

/**
 * Current versions touching `from` to `to` (local dates, inclusive), each on its own clock
 * (`timingDates`): a 10pm Los Angeles event is on the 18th even for a Detroit household. Confirmed ones only,
 * unless `statuses` says otherwise. Sorted by when they start (an all-day one in the
 * household's zone, the others in their own), then all-day and time TBD before timed,
 * then by title. A stored version that does not parse is left out and logged by id.
 */
export async function listAppointments(
  prisma: PrismaClient,
  householdId: string,
  range: { from: string; to: string; statuses?: readonly AppointmentStatus[] },
): Promise<Appointment[]> {
  const household = await prisma.household.findUnique({ where: { id: householdId }, select: { timeZone: true } });
  // A household with no zone holds no appointments.
  const householdTimeZone = storedTimeZone(household?.timeZone ?? null);
  if (householdTimeZone === null) {
    // Chosen, but unknown to this runtime's zone data: worth a line, unlike a household that hasn't chosen yet.
    if (household?.timeZone) console.warn(`Listed nothing for household ${householdId}: its stored time zone is not one this runtime knows`);
    return [];
  }
  const statuses = range.statuses ?? ["confirmed"];
  const from = asDate(range.from);
  const to = asDate(range.to);

  // Any version in the range: an appointment moved out of it still has one there, so the
  // current version is checked again below.
  const candidates = await prisma.appointmentVersion.findMany({
    where: { appointment: { householdId }, startDate: { lte: to }, endDate: { gte: from } },
    select: { appointmentId: true },
    distinct: ["appointmentId"],
  });
  const latest = await prisma.appointmentVersion.findMany({
    where: { appointmentId: { in: candidates.map((c) => c.appointmentId) } },
    orderBy: [{ appointmentId: "asc" }, { version: "desc" }],
    distinct: ["appointmentId"],
    include: withMembers,
  });

  const listed: { event: Appointment; start: number }[] = [];
  for (const row of latest) {
    if (row.startDate > to || row.endDate < from || !statuses.includes(row.status)) continue;
    let event: Appointment;
    try {
      event = toAppointment(row);
    } catch {
      // Ids only: what an appointment says stays out of the logs.
      console.warn(`Left appointment ${row.appointmentId} (version ${row.version}) out of a list: it does not parse`);
      continue;
    }
    listed.push({ event, start: toUtcRange(event.timing, householdTimeZone).start.getTime() });
  }
  return listed
    .sort(
      (a, b) =>
        a.start - b.start ||
        KIND_ORDER[a.event.timing.kind] - KIND_ORDER[b.event.timing.kind] ||
        // A fixed locale, so the order is the same on a laptop and on Lambda.
        a.event.title.localeCompare(b.event.title, "en"),
    )
    .map((l) => l.event);
}
