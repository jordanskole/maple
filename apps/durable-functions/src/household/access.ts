import { createHash } from "node:crypto";
import { ChatRefusal, postMessage, type Actor } from "@maple/chat";
import type { FileStore } from "@maple/datasets";
import { calendarMembers, findHousehold, findMember, listAppointments, type PrismaClient } from "@maple/prisma";
import { addDays, agendaWindow, hasPermission, startOfLocalDay, toUtcRange, type HouseholdAccess, type Timing } from "@maple/schema";
import type { ReactorInput } from "../run/types.js";

/** Turns an idempotency key into a chat `clientId`. Never change it: a post retried across a deploy would show twice. */
export const CLIENT_ID_NAMESPACE = "4f0c3b52-8d1e-4a7b-9c36-2e5d7a90b1f4";

/** A UUID v5 (RFC 9562): the same id for the same name, every time. */
function uuidV5(name: string, namespace: string): string {
  const bytes = createHash("sha1").update(Buffer.from(namespace.replaceAll("-", ""), "hex")).update(name).digest().subarray(0, 16);
  bytes.writeUInt8((bytes.readUInt8(6) & 0x0f) | 0x50, 6);
  bytes.writeUInt8((bytes.readUInt8(8) & 0x3f) | 0x80, 8);
  return bytes.toString("hex").replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, "$1-$2-$3-$4-$5");
}

/** As the app's calendar lists a day. */
const KIND_ORDER = { allDay: 0, timeTbd: 1, timed: 2 } as const;

/** An appointment's time on `day`, in the calendar screen's words. */
function timeOn(day: string, timing: Timing, timeZone: string): string {
  if (timing.kind === "allDay") return "All day";
  if (timing.kind === "timeTbd") return "Time TBD";
  const { start } = toUtcRange(timing, timeZone);
  // Started the day before: its start time would read as today's.
  if (start < startOfLocalDay(day, timeZone)) return "Continues";
  return new Intl.DateTimeFormat("en-US", { timeZone, hour: "numeric", minute: "2-digit" }).format(start);
}

/** The household a run's actions act in, for the automation version the run is pinned to. Reads nothing until asked. */
export function createHouseholdAccess({ prisma, files }: { prisma: PrismaClient; files: FileStore }, input: ReactorInput): HouseholdAccess {
  const { householdId } = input;
  const timeZone = async () => (await findHousehold(prisma, householdId))?.timeZone ?? null;

  /**
   * The automation as a chat author, once whoever saved this version is known to still be allowed to post.
   * Their access to the room is not asked about: a post is an announcement, and may reach a room they have left.
   */
  async function poster(): Promise<Actor> {
    const version = await prisma.automationVersion.findFirst({
      where: { id: input.version.id, definitionId: input.definition.id, definition: { householdId } },
      select: { createdById: true, definition: { select: { principalId: true, createdById: true } } },
    });
    if (version === null) throw new Error("This version of the automation is not in this household");
    const { definition } = version;
    const found = await findMember(prisma, version.createdById ?? definition.createdById);
    // Someone from another household is never named.
    const author = found?.householdId === householdId ? found : null;
    const mayPost = author !== null && author.removedAt === null && hasPermission(author.permissions, "create:message@self");
    if (!mayPost) throw new Error(`${author?.displayName ?? "Whoever saved it"} can no longer post messages, so this automation can't either`);
    if (definition.principalId === null) throw new Error("This automation has no chat identity yet");
    return { id: definition.principalId, kind: "automation", householdId };
  }

  return {
    householdId,
    timeZone,

    async postMessage(roomId, { body, card }, idempotencyKey) {
      const actor = await poster();
      const message = { body, card, parentId: null, clientId: uuidV5(idempotencyKey, CLIENT_ID_NAMESPACE) };
      try {
        const { id } = await postMessage({ prisma, store: files }, actor, roomId, message);
        return { messageId: id };
      } catch (error) {
        // Said the same for a room that doesn't exist, and in words for the run log.
        if (error instanceof ChatRefusal) throw new Error("This automation can't post in that room", { cause: error });
        throw error;
      }
    },

    async listAppointments(day) {
      const zone = await timeZone();
      if (zone === null) throw new Error("Set the household's time zone first");
      // Two days either side, then cut on the household's clock: see agendaWindow.
      const nearby = await listAppointments(prisma, householdId, {
        from: addDays(day, -2),
        to: addDays(day, 2),
        statuses: ["confirmed", "tentative"],
      });
      const appointments = agendaWindow(nearby, zone, { from: day, to: day }).sort(
        (a, b) => KIND_ORDER[a.timing.kind] - KIND_ORDER[b.timing.kind],
      );
      const members = await calendarMembers(prisma, householdId, [...new Set(appointments.flatMap((a) => a.memberIds))]);
      return appointments.map(({ title, timing, location, memberIds }) => ({
        title,
        time: timeOn(day, timing, zone),
        location: location ?? "",
        people: members.filter((member) => memberIds.includes(member.id)).map((member) => member.displayName),
      }));
    },
  };
}
