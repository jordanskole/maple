import { ChatRefusal, postMessage, type Actor } from "@maple/chat";
import type { FileStore } from "@maple/datasets";
import {
  accessToken,
  GmailRefused,
  listMessageIds,
  mailboxTokenName,
  newMailQuery,
  type GoogleClient,
  type SecretStore,
} from "@maple/gmail";
import {
  calendarMembers,
  findHousehold,
  findMember,
  findOwnMailbox,
  listAppointments,
  markNeedsReconnect,
  type MemberWithRoles,
  type PrismaClient,
} from "@maple/prisma";
import {
  addDays,
  agendaWindow,
  hasPermission,
  isSafeSearch,
  MailIdsSchema,
  MAX_MAIL_IDS,
  MAX_SEARCH_RESULTS,
  PERMISSIONS,
  startOfLocalDay,
  toUtcRange,
  type HouseholdAccess,
  type Timing,
} from "@maple/schema";
import { v5 as uuidv5 } from "uuid";
import type { ReactorInput } from "../run/types.js";

/** Turns an idempotency key into a chat `clientId`. Never change it: a post retried across a deploy would show twice. */
export const CLIENT_ID_NAMESPACE = "4f0c3b52-8d1e-4a7b-9c36-2e5d7a90b1f4";

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * What a run's household access uses. `google` is null when the deployment has no Google client; it is read only
 * when an action asks for mail. `fetchImpl` is for tests.
 */
export type HouseholdAccessDeps = {
  prisma: PrismaClient;
  files: FileStore;
  secrets: SecretStore;
  google: () => Promise<GoogleClient | null>;
  fetchImpl?: typeof fetch;
};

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
export function createHouseholdAccess(
  { prisma, files, secrets, google, fetchImpl = fetch }: HouseholdAccessDeps,
  input: ReactorInput,
): HouseholdAccess {
  const { householdId } = input;
  const timeZone = async () => (await findHousehold(prisma, householdId))?.timeZone ?? null;

  /**
   * Whoever saved the version this run is pinned to (else the definition's creator, for an old version), and the
   * automation's chat identity. `author` is null for someone who isn't a member of this household: they are never named.
   */
  async function saver(): Promise<{ author: MemberWithRoles | null; principalId: string | null }> {
    const version = await prisma.automationVersion.findFirst({
      where: { id: input.version.id, definitionId: input.definition.id, definition: { householdId } },
      select: { createdById: true, definition: { select: { principalId: true, createdById: true } } },
    });
    if (version === null) throw new Error("This version of the automation is not in this household");
    const { definition } = version;
    const found = await findMember(prisma, version.createdById ?? definition.createdById);
    return { author: found?.householdId === householdId ? found : null, principalId: definition.principalId };
  }

  /**
   * The automation as a chat author, once whoever saved this version is known to still be allowed to post.
   * Their access to the room is not asked about: a post is an announcement, and may reach a room they have left.
   */
  async function poster(): Promise<Actor> {
    const { author, principalId } = await saver();
    const mayPost = author !== null && author.removedAt === null && hasPermission(author.permissions, "create:message@self");
    if (!mayPost) throw new Error(`${author?.displayName ?? "Whoever saved it"} can no longer post messages, so this automation can't either`);
    if (principalId === null) throw new Error("This automation has no chat identity yet");
    return { id: principalId, kind: "automation", householdId };
  }

  /**
   * An access token for one of the saver's own connected mailboxes. Every refusal is in fixed words: never an
   * address, a search, a token or Google's reply. Another person's mailbox gets the same words as a missing one.
   */
  async function mailToken(mailboxId: string): Promise<string> {
    const { author } = await saver();
    if (author === null || author.removedAt !== null) throw new Error("Whoever saved it is no longer in the household");
    if (!hasPermission(author.permissions, PERMISSIONS.READ_MAIL_SELF)) {
      throw new Error(`${author.displayName} can no longer read mail, so this automation can't either`);
    }
    const mailbox = await findOwnMailbox(prisma, author.id, mailboxId);
    if (mailbox === null || mailbox.disconnectedAt !== null) throw new Error("That mailbox isn't connected");
    // A store's own error (access denied, throttling) names the parameter's ARN: it goes in `cause`, which the run log
    // never shows (`messageOf` in the reactor reads the step's own message), and the words are fixed.
    const client = await google().catch((error: unknown) => {
      throw new Error("Gmail's settings couldn't be read.", { cause: error });
    });
    if (client === null) throw new Error("Gmail isn't set up");
    const needsReconnecting = () => new Error("This mailbox needs reconnecting in Connections");
    // Google refused it before: asking again would only be refused again.
    if (mailbox.needsReconnect) throw needsReconnecting();
    const refreshToken = await secrets.get(mailboxTokenName(author.id, mailbox.id)).catch((error: unknown) => {
      throw new Error("The mailbox's token couldn't be read.", { cause: error });
    });
    // A connected row with no token is left by a rare double failure while connecting: only reconnecting mends it.
    if (refreshToken === null) {
      await markNeedsReconnect(prisma, mailbox.id);
      throw needsReconnecting();
    }
    try {
      return await accessToken({ client, refreshToken }, fetchImpl);
    } catch (error) {
      if (!(error instanceof GmailRefused)) throw error;
      await markNeedsReconnect(prisma, mailbox.id);
      throw needsReconnecting();
    }
  }

  /** The search, checked before anything is asked. Its text is never in the error. */
  function checkSearch(q: string): void {
    if (!isSafeSearch(q)) throw new Error("That search can't be run: check that its brackets and quotes are closed, and that it has no curly braces");
  }

  /**
   * This run's start and the last successful one's, or a day before this one's on the first run. A run's start is its
   * instance's `createdAt`, so a retried step ends its period at the same time. Its start can move later if an
   * overlapping run finishes between attempts; that only narrows the period, and the overlapping run read the rest.
   */
  async function newMailPeriod(): Promise<{ from: Date; to: Date }> {
    const definitionId = input.definition.id;
    const run = await prisma.automationInstance.findFirst({
      where: { definitionId, householdId, triggerEventId: input.event.id },
      select: { createdAt: true },
    });
    if (run === null) throw new Error("This run has no record yet");
    const to = run.createdAt;
    const last = await prisma.automationInstance.findFirst({
      where: { definitionId, householdId, status: "done", createdAt: { lt: to } },
      orderBy: { createdAt: "desc" },
      select: { createdAt: true },
    });
    return { from: last?.createdAt ?? new Date(to.getTime() - DAY_MS), to };
  }

  return {
    householdId,
    timeZone,

    async postMessage(roomId, { body, card }, idempotencyKey) {
      const actor = await poster();
      const message = { body, card, parentId: null, clientId: uuidv5(idempotencyKey, CLIENT_ID_NAMESPACE) };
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

    async searchMail(mailboxId, q, max) {
      checkSearch(q);
      if (!Number.isInteger(max) || max < 1 || max > MAX_SEARCH_RESULTS) throw new Error(`Ask for 1 to ${MAX_SEARCH_RESULTS} emails`);
      const token = await mailToken(mailboxId);
      return MailIdsSchema.parse(await listMessageIds(token, { q, max }, fetchImpl));
    },

    async newMail(mailboxId, q) {
      if (q !== undefined) checkSearch(q);
      const token = await mailToken(mailboxId);
      const { from, to } = await newMailPeriod();
      return MailIdsSchema.parse(await listMessageIds(token, { q: newMailQuery(q, from, to), max: MAX_MAIL_IDS }, fetchImpl));
    },
  };
}
