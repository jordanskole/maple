import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { syncRooms } from "@maple/chat";
import { localFileStore, type FileStore } from "@maple/datasets";
import { mailboxTokenName, newMailQuery, type GoogleClient, type SecretStore } from "@maple/gmail";
import {
  createAutomation,
  createMember,
  createPrismaClient,
  ensureStarterRoles,
  markDisconnected,
  saveAppointment,
  upsertConnectedMailbox,
} from "@maple/prisma";
import { foldChatEvents, PERMISSIONS, type AppointmentContent, type Card, type ChatMessage, type Timing } from "@maple/schema";
import { v5 as uuidv5 } from "uuid";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { makeEvent } from "../../test/fixtures.js";
import type { ReactorInput } from "../run/types.js";
import { CLIENT_ID_NAMESPACE, createHouseholdAccess } from "./access.js";

const DETROIT = "America/Detroit";
const CARD: Card = { v: 1, blocks: [{ type: "heading", text: "Today" }] };
const KEY = "reactor-abc:action-0-postMessage";

const CLIENT: GoogleClient = { clientId: "client-id", clientSecret: "client-secret" };
const ADDRESS = "parent.a@school.example";
const REFRESH_TOKEN = "refresh-token-7f3a";
const ACCESS_TOKEN = "access-token-9c1e";
const SEARCH = "from:teacher.q@school.example has:attachment";
const DAY_MS = 24 * 60 * 60 * 1000;

/** For tests: a Map standing in for Parameter Store. */
function memorySecrets(): SecretStore & { values: Map<string, string> } {
  const values = new Map<string, string>();
  return {
    values,
    get: async (name) => values.get(name) ?? null,
    put: async (name, value) => void values.set(name, value),
    delete: async (name) => void values.delete(name),
  };
}

/**
 * Google's token and message-list endpoints. It trades only REFRESH_TOKEN, lists only for ACCESS_TOKEN, and keeps every
 * call. Set `refused` to answer `invalid_grant`, `tokenStatus` to fail the token endpoint, or `listStatus` to fail the list.
 */
function fakeGoogle() {
  const state = { refused: false, tokenStatus: 200, listStatus: 200, ids: ["18c1a", "18c1b"], hasMore: false };
  const calls: URL[] = [];
  const fetchImpl: typeof fetch = async (input, init) => {
    const url = new URL(String(input));
    calls.push(url);
    if (url.href === "https://oauth2.googleapis.com/token") {
      if (state.tokenStatus !== 200) return new Response(null, { status: state.tokenStatus });
      const form = new URLSearchParams(String(init?.body));
      if (state.refused || form.get("refresh_token") !== REFRESH_TOKEN) {
        return Response.json({ error: "invalid_grant", error_description: `Token has been expired or revoked for ${ADDRESS}` }, { status: 400 });
      }
      return Response.json({ access_token: ACCESS_TOKEN, expires_in: 3599 });
    }
    if (url.origin + url.pathname === "https://gmail.googleapis.com/gmail/v1/users/me/messages") {
      if (new Headers(init?.headers).get("authorization") !== `Bearer ${ACCESS_TOKEN}`) return new Response(null, { status: 401 });
      if (state.listStatus !== 200) return Response.json({ error: { message: `Quota for ${ADDRESS}` } }, { status: state.listStatus });
      return Response.json({
        messages: state.ids.map((id) => ({ id, threadId: `thread-${id}` })),
        resultSizeEstimate: state.ids.length,
        ...(state.hasMore ? { nextPageToken: "next" } : {}),
      });
    }
    return new Response(null, { status: 404 });
  };
  const lists = () => calls.filter((url) => url.hostname === "gmail.googleapis.com");
  return { state, calls, lists, fetchImpl };
}

describe.skipIf(!process.env.DATABASE_URL)("createHouseholdAccess (local Postgres)", () => {
  const prisma = createPrismaClient();
  const householdIds: string[] = [];
  let dir: string;
  let files: FileStore;

  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), "household-access-test-"));
    files = localFileStore(dir);
  });
  afterEach(() => rm(dir, { recursive: true }));
  afterAll(async () => {
    const where = { householdId: { in: householdIds } };
    await prisma.mailbox.deleteMany({ where: { member: where } });
    await prisma.automationInstance.deleteMany({ where });
    await prisma.appointmentVersionMember.deleteMany({ where: { version: { appointment: where } } });
    await prisma.appointmentVersion.deleteMany({ where: { appointment: where } });
    await prisma.appointment.deleteMany({ where });
    await prisma.room.deleteMany({ where });
    await prisma.automationVersion.deleteMany({ where: { definition: where } });
    await prisma.automationDefinition.deleteMany({ where });
    await prisma.memberRole.deleteMany({ where: { member: where } });
    await prisma.member.deleteMany({ where });
    await prisma.principal.deleteMany({ where });
    await prisma.role.deleteMany({ where });
    await prisma.household.deleteMany({ where: { id: { in: householdIds } } });
    await prisma.$disconnect();
  });

  /** A household whose Parent A made an automation that is in the Family room with them. */
  async function setup({ timeZone = DETROIT, google = CLIENT }: { timeZone?: string | null; google?: GoogleClient | null } = {}) {
    const { id: householdId } = await prisma.household.create({ data: { name: `Test household ${randomUUID()}`, timeZone } });
    householdIds.push(householdId);
    await ensureStarterRoles(prisma, householdId);
    const { id: roleId } = await prisma.role.findUniqueOrThrow({ where: { householdId_name: { householdId, name: "parent" } } });
    const person = (displayName: string) => createMember(prisma, { householdId, displayName, roleIds: [roleId] });
    const author = await person("Parent A");
    const other = await person("Parent B");
    const { id: roomId } = await prisma.room.create({
      data: { householdId, name: "Family", visibility: "private", members: { create: [{ principalId: author.id }, { principalId: other.id }] } },
    });
    const automation = await createAutomation(prisma, {
      householdId,
      name: "Morning brief",
      createdById: author.id,
      config: { trigger: { eventType: "Maple.Test.Triggered" }, actions: [{ order: 0, action: { type: "logNote", text: "hi" } }] },
      roomIds: [roomId],
    });
    const { id, version, config } = automation.versions[0]!;
    const input: ReactorInput = {
      householdId,
      definition: { id: automation.id, name: automation.name },
      version: { id, version, config },
      event: makeEvent({ householdid: householdId }),
    };
    const secrets = memorySecrets();
    const fake = fakeGoogle();
    const access = (changes: Partial<ReactorInput> = {}) =>
      createHouseholdAccess({ prisma, files, secrets, google: async () => google, fetchImpl: fake.fetchImpl }, { ...input, ...changes });
    /** The room as Parent B sees it. */
    const messages = async (): Promise<ChatMessage[]> => {
      const { rooms } = await syncRooms({ prisma, store: files }, { id: other.id, kind: "member", householdId }, {});
      return foldChatEvents(rooms.find((room) => room.id === roomId)!.page!.events);
    };
    /** A Gmail mailbox of `memberId`'s, with its token stored. */
    const connect = async (memberId = author.id, address = ADDRESS) => {
      const mailbox = await upsertConnectedMailbox(prisma, { memberId, provider: "gmail", address });
      await secrets.put(mailboxTokenName(memberId, mailbox.id), REFRESH_TOKEN);
      return mailbox;
    };
    /** A run of this automation, as the reactor records it. */
    const run = (triggerEventId: string, status: string, createdAt: Date) =>
      prisma.automationInstance.create({
        data: { definitionId: automation.id, versionId: id, householdId, triggerEventId, snapshot: {}, status, executionName: `reactor-${triggerEventId}`, runId: triggerEventId, createdAt },
      });
    return { householdId, author, other, roomId, automation, input, access, messages, versionId: id, secrets, google: fake, connect, run };
  }

  const remove = (id: string) => prisma.member.update({ where: { id }, data: { removedAt: new Date() } });
  const PARENT_A_REFUSED = "Parent A can no longer post messages, so this automation can't either";

  it("posts as the automation with the card", async () => {
    const t = await setup();
    const { messageId } = await t.access().postMessage(t.roomId, { body: "Good morning", card: CARD }, KEY);
    expect(await t.messages()).toMatchObject([
      { id: messageId, authorId: t.automation.principalId, body: "Good morning", card: CARD, parentId: null, clientId: uuidv5(KEY, CLIENT_ID_NAMESPACE) },
    ]);
  });

  it("a retried post reuses its clientId, so it shows once", async () => {
    const t = await setup();
    await t.access().postMessage(t.roomId, { body: "Good morning" }, KEY);
    await t.access().postMessage(t.roomId, { body: "Good morning" }, KEY);
    expect(await t.messages()).toHaveLength(1);
    await t.access().postMessage(t.roomId, { body: "Good morning" }, `${KEY}-2`);
    expect(await t.messages()).toHaveLength(2);
  });

  it("refuses when the version's author was removed, and posts nothing", async () => {
    const t = await setup();
    await remove(t.author.id);
    await expect(t.access().postMessage(t.roomId, { body: "Hi" }, KEY)).rejects.toThrow(PARENT_A_REFUSED);
    expect(await t.messages()).toEqual([]);
  });

  it("refuses when the author lost create:message@self", async () => {
    const t = await setup();
    await prisma.memberRole.deleteMany({ where: { memberId: t.author.id } });
    await expect(t.access().postMessage(t.roomId, { body: "Hi" }, KEY)).rejects.toThrow(PARENT_A_REFUSED);
    expect(await t.messages()).toEqual([]);
  });

  it("asks about who saved the version, not who created the automation", async () => {
    const t = await setup();
    await prisma.automationVersion.update({ where: { id: t.versionId }, data: { createdById: t.other.id } });
    await remove(t.author.id);
    await t.access().postMessage(t.roomId, { body: "Hi" }, KEY);
    expect(await t.messages()).toHaveLength(1);
  });

  it("doesn't name an author from another household", async () => {
    const t = await setup();
    const stranger = await setup();
    await prisma.automationVersion.update({ where: { id: t.versionId }, data: { createdById: stranger.author.id } });
    await expect(t.access().postMessage(t.roomId, { body: "Hi" }, KEY)).rejects.toThrow(/^Whoever saved it can no longer post messages/);
  });

  it("falls back to the definition's creator for an old version", async () => {
    const t = await setup();
    await prisma.automationVersion.update({ where: { id: t.versionId }, data: { createdById: null } });
    await t.access().postMessage(t.roomId, { body: "Hi" }, KEY);
    expect(await t.messages()).toHaveLength(1);
    await remove(t.author.id);
    await expect(t.access().postMessage(t.roomId, { body: "Hi" }, KEY)).rejects.toThrow(PARENT_A_REFUSED);
  });

  it("still posts after the author left the room", async () => {
    const t = await setup();
    await prisma.roomMember.deleteMany({ where: { roomId: t.roomId, principalId: t.author.id } });
    await t.access().postMessage(t.roomId, { body: "Hi" }, KEY);
    expect(await t.messages()).toHaveLength(1);
  });

  it("refuses a room the automation isn't in, whether or not it exists", async () => {
    const t = await setup();
    const { id: elsewhere } = await prisma.room.create({ data: { householdId: t.householdId, name: "Open", visibility: "public" } });
    for (const roomId of [elsewhere, randomUUID()]) {
      await expect(t.access().postMessage(roomId, { body: "Hi" }, KEY)).rejects.toThrow("This automation can't post in that room");
    }
  });

  it("refuses a version that is not the automation's, or not the household's", async () => {
    const t = await setup();
    const stranger = await setup();
    const refused = "This version of the automation is not in this household";
    await expect(t.access({ version: stranger.input.version }).postMessage(t.roomId, { body: "Hi" }, KEY)).rejects.toThrow(refused);
    await expect(t.access({ householdId: stranger.householdId }).postMessage(t.roomId, { body: "Hi" }, KEY)).rejects.toThrow(refused);
  });

  it("refuses an automation with no principal yet", async () => {
    const t = await setup();
    await prisma.automationDefinition.update({ where: { id: t.automation.id }, data: { principalId: null } });
    await expect(t.access().postMessage(t.roomId, { body: "Hi" }, KEY)).rejects.toThrow("This automation has no chat identity yet");
  });

  describe("appointments", () => {
    const timed = (start: string, end: string | null = null, timeZone = DETROIT): Timing => ({ kind: "timed", start, end, timeZone });

    it("lists the day's appointments with times in the household zone", async () => {
      const t = await setup();
      const add = (title: string, timing: Timing, rest: Partial<AppointmentContent> = {}) =>
        saveAppointment(prisma, {
          householdId: t.householdId,
          createdById: t.author.id,
          content: { title, timing, description: null, location: null, url: null, status: "confirmed", memberIds: [], extensions: {}, ...rest },
        });
      await add("Dentist", timed("2026-12-18T15:30"), { location: "Main St", memberIds: [t.other.id, t.author.id] });
      await add("Call", timed("2026-12-18T06:00", null, "America/Los_Angeles"), { status: "tentative" });
      await add("Forms due", { kind: "timeTbd", date: "2026-12-18", timeZone: DETROIT });
      await add("Night shift", timed("2026-12-17T22:00", "2026-12-18T06:00"));
      await add("Visitors", { kind: "allDay", start: "2026-12-17", endInclusive: "2026-12-19" });
      await add("Cancelled", timed("2026-12-18T10:00"), { status: "cancelled" });
      await add("Late in Los Angeles", timed("2026-12-18T22:30", null, "America/Los_Angeles"));

      const none = { location: "", people: [] };
      expect(await t.access().listAppointments("2026-12-18")).toEqual([
        { title: "Visitors", time: "All day", ...none },
        { title: "Forms due", time: "Time TBD", ...none },
        { title: "Night shift", time: "Continues", ...none },
        { title: "Call", time: "9:00 AM", ...none },
        { title: "Dentist", time: "3:30 PM", location: "Main St", people: ["Parent A", "Parent B"] },
      ]);
    });

    it("gives the household's zone, and lists nothing without one", async () => {
      expect(await (await setup()).access().timeZone()).toBe(DETROIT);
      const t = await setup({ timeZone: null });
      expect(await t.access().timeZone()).toBeNull();
      await expect(t.access().listAppointments("2026-12-18")).rejects.toThrow("Set the household's time zone first");
    });
  });

  describe("mail", () => {
    const NOT_CONNECTED = "That mailbox isn't connected";
    const RECONNECT = "This mailbox needs reconnecting in Connections";
    /** The parent role, which Parent A holds, less `read:mail@self`. */
    async function withoutReadMail(householdId: string) {
      const where = { householdId_name: { householdId, name: "parent" } };
      const { permissions } = await prisma.role.findUniqueOrThrow({ where });
      expect(permissions).toContain(PERMISSIONS.READ_MAIL_SELF);
      await prisma.role.update({ where, data: { permissions: permissions.filter((p) => p !== PERMISSIONS.READ_MAIL_SELF) } });
    }

    it("searches the saver's mailbox and returns ids only", async () => {
      const t = await setup();
      const mailbox = await t.connect();
      t.google.state.hasMore = true;
      expect(await t.access().searchMail(mailbox.id, SEARCH, 25)).toEqual({ ids: ["18c1a", "18c1b"], hasMore: true });
      const [list] = t.google.lists();
      expect(list?.searchParams.get("q")).toBe(SEARCH);
      expect(list?.searchParams.get("maxResults")).toBe("25");
      expect(list?.searchParams.get("includeSpamTrash")).toBe("false");
    });

    it("refuses when the saver was removed, lost read:mail@self, or disconnected the mailbox, and calls Google never", async () => {
      const removed = await setup();
      const removedBox = await removed.connect();
      await remove(removed.author.id);
      await expect(removed.access().searchMail(removedBox.id, SEARCH, 25)).rejects.toThrow(/^Whoever saved it is no longer in the household$/);
      await expect(removed.access().newMail(removedBox.id, SEARCH)).rejects.toThrow(/^Whoever saved it is no longer in the household$/);

      const unread = await setup();
      const unreadBox = await unread.connect();
      await withoutReadMail(unread.householdId);
      await expect(unread.access().searchMail(unreadBox.id, SEARCH, 25)).rejects.toThrow(
        /^Parent A can no longer read mail, so this automation can't either$/,
      );

      const gone = await setup();
      const goneBox = await gone.connect();
      await markDisconnected(prisma, goneBox.id);
      await expect(gone.access().searchMail(goneBox.id, SEARCH, 25)).rejects.toThrow(new RegExp(`^${NOT_CONNECTED}$`));

      for (const t of [removed, unread, gone]) expect(t.google.calls).toEqual([]);
    });

    it("asks about who saved the version, not who created the automation", async () => {
      const t = await setup();
      const mailbox = await t.connect(t.other.id, "parent.b@school.example");
      await prisma.automationVersion.update({ where: { id: t.versionId }, data: { createdById: t.other.id } });
      expect((await t.access().searchMail(mailbox.id, SEARCH, 25)).ids).toHaveLength(2);
    });

    it("doesn't name a saver from another household", async () => {
      const t = await setup();
      const stranger = await setup();
      const mailbox = await stranger.connect(stranger.author.id, "stranger@school.example");
      await prisma.automationVersion.update({ where: { id: t.versionId }, data: { createdById: stranger.author.id } });
      await expect(t.access().searchMail(mailbox.id, SEARCH, 25)).rejects.toThrow(/^Whoever saved it is no longer in the household$/);
      expect(t.google.calls).toEqual([]);
    });

    it("refuses another member's mailbox with the same words as a missing one", async () => {
      const t = await setup();
      const theirs = await t.connect(t.other.id, "parent.b@school.example");
      for (const mailboxId of [theirs.id, randomUUID(), "not-a-mailbox-id"]) {
        await expect(t.access().searchMail(mailboxId, SEARCH, 25)).rejects.toThrow(new RegExp(`^${NOT_CONNECTED}$`));
      }
      expect(t.google.calls).toEqual([]);
    });

    it("refuses when Gmail isn't set up, and calls Google never", async () => {
      const t = await setup({ google: null });
      const mailbox = await t.connect();
      await expect(t.access().searchMail(mailbox.id, SEARCH, 25)).rejects.toThrow(/^Gmail isn't set up$/);
      expect(t.google.calls).toEqual([]);
    });

    it("marks the mailbox and says to reconnect when Google refuses the token", async () => {
      const t = await setup();
      const mailbox = await t.connect();
      t.google.state.refused = true;
      await expect(t.access().searchMail(mailbox.id, SEARCH, 25)).rejects.toThrow(new RegExp(`^${RECONNECT}$`));
      expect(await prisma.mailbox.findUniqueOrThrow({ where: { id: mailbox.id } })).toMatchObject({ needsReconnect: true, disconnectedAt: null });
      expect(t.google.lists()).toEqual([]);
      // Marked, so the next run doesn't ask Google again.
      const before = t.google.calls.length;
      await expect(t.access().newMail(mailbox.id, undefined)).rejects.toThrow(new RegExp(`^${RECONNECT}$`));
      expect(t.google.calls).toHaveLength(before);
    });

    it("treats a missing token like a refused one", async () => {
      const t = await setup();
      const mailbox = await t.connect();
      t.secrets.values.clear();
      await expect(t.access().searchMail(mailbox.id, SEARCH, 25)).rejects.toThrow(new RegExp(`^${RECONNECT}$`));
      expect(await prisma.mailbox.findUniqueOrThrow({ where: { id: mailbox.id } })).toMatchObject({ needsReconnect: true });
      expect(t.google.calls).toEqual([]);
    });

    it("doesn't mark the mailbox when Google fails for its own reasons", async () => {
      const t = await setup();
      const mailbox = await t.connect();
      t.google.state.tokenStatus = 500;
      await expect(t.access().searchMail(mailbox.id, SEARCH, 25)).rejects.toThrow();
      t.google.state.tokenStatus = 200;
      t.google.state.listStatus = 429;
      await expect(t.access().searchMail(mailbox.id, SEARCH, 25)).rejects.toThrow();
      expect(await prisma.mailbox.findUniqueOrThrow({ where: { id: mailbox.id } })).toMatchObject({ needsReconnect: false });
    });
    it("says in fixed words that the token or Google client couldn't be read, keeping the store's error as the cause", async () => {
      const fault = Object.assign(new Error("User is not authorized to perform ssm:GetParameter on arn:aws:ssm:us-east-2:000000000000:parameter/maple/mail"), {
        name: "AccessDeniedException",
      });
      const t = await setup();
      const mailbox = await t.connect();
      t.secrets.get = async () => Promise.reject(fault);
      const error = await t.access().searchMail(mailbox.id, SEARCH, 25).catch((thrown: unknown) => thrown);
      expect(error).toBeInstanceOf(Error);
      expect((error as Error).message).toBe("The mailbox's token couldn't be read.");
      expect((error as Error).cause).toBe(fault);
      // Not Google's refusal: the mailbox isn't marked, and Google is never asked.
      expect(await prisma.mailbox.findUniqueOrThrow({ where: { id: mailbox.id } })).toMatchObject({ needsReconnect: false });
      expect(t.google.calls).toEqual([]);

      const unreadable = await setup();
      const other = await unreadable.connect();
      const access = createHouseholdAccess(
        { prisma, files, secrets: unreadable.secrets, google: async () => Promise.reject(fault), fetchImpl: unreadable.google.fetchImpl },
        unreadable.input,
      );
      await expect(access.newMail(other.id, undefined)).rejects.toThrow(/^Gmail's settings couldn't be read\.$/);
    });

    it("refuses an unsafe search or a count out of range before asking anyone", async () => {
      const t = await setup();
      const mailbox = await t.connect();
      await expect(t.access().searchMail(mailbox.id, "(from:a OR from:b", 25)).rejects.toThrow(/^That search can't be run/);
      await expect(t.access().newMail(mailbox.id, '"half quoted')).rejects.toThrow(/^That search can't be run/);
      for (const max of [0, 101, 2.5]) await expect(t.access().searchMail(mailbox.id, SEARCH, max)).rejects.toThrow(/^Ask for 1 to 100 emails/);
      expect(t.google.calls).toEqual([]);
    });

    it("new mail runs from the last done run's start to this run's start", async () => {
      const t = await setup();
      const mailbox = await t.connect();
      const done = new Date("2026-12-20T07:00:00.123Z");
      await t.run("event-done", "done", done);
      await t.run("event-failed", "failed", new Date("2026-12-20T19:00:00Z"));
      const now = new Date("2026-12-21T07:00:00.456Z");
      await t.run(t.input.event.id, "running", now);
      // A later done run, as if replayed out of order, doesn't count.
      await t.run("event-later", "done", new Date("2026-12-22T07:00:00Z"));

      expect(await t.access().newMail(mailbox.id, "from:school.example")).toEqual({ ids: ["18c1a", "18c1b"], hasMore: false });
      const [list] = t.google.lists();
      expect(list?.searchParams.get("q")).toBe(newMailQuery("from:school.example", done, now));
      expect(list?.searchParams.get("maxResults")).toBe("500");
    });

    it("new mail looks back one day on the first run", async () => {
      const t = await setup();
      const mailbox = await t.connect();
      const now = new Date("2026-12-21T07:00:00Z");
      await t.run("event-failed", "failed", new Date("2026-12-20T19:00:00Z"));
      await t.run(t.input.event.id, "running", now);
      // Another automation's done run is not this one's.
      const other = await setup();
      await prisma.automationInstance.create({
        data: {
          definitionId: other.automation.id,
          versionId: other.versionId,
          householdId: other.householdId,
          triggerEventId: "event-elsewhere",
          snapshot: {},
          status: "done",
          executionName: "reactor-elsewhere",
          runId: "elsewhere",
          createdAt: new Date("2026-12-21T06:00:00Z"),
        },
      });

      await t.access().newMail(mailbox.id, undefined);
      expect(t.google.lists()[0]?.searchParams.get("q")).toBe(newMailQuery(undefined, new Date(now.getTime() - DAY_MS), now));
    });

    it("no error message contains the address, the search or the token", async () => {
      const failures: Error[] = [];
      const collect = (attempt: Promise<object>) =>
        attempt.then(
          () => expect.fail("expected a refusal"),
          (error: Error) => void failures.push(error),
        );

      const refused = await setup();
      const refusedBox = await refused.connect();
      refused.google.state.refused = true;
      await collect(refused.access().searchMail(refusedBox.id, SEARCH, 25));

      const faulty = await setup();
      const faultyBox = await faulty.connect();
      faulty.google.state.listStatus = 429;
      await collect(faulty.access().searchMail(faultyBox.id, SEARCH, 25));
      await faulty.run(faulty.input.event.id, "running", new Date("2026-12-21T07:00:00Z"));
      await collect(faulty.access().newMail(faultyBox.id, SEARCH));

      const removed = await setup();
      const removedBox = await removed.connect();
      await remove(removed.author.id);
      await collect(removed.access().searchMail(removedBox.id, SEARCH, 25));

      const unread = await setup();
      const unreadBox = await unread.connect();
      await withoutReadMail(unread.householdId);
      await collect(unread.access().searchMail(unreadBox.id, SEARCH, 25));

      const t = await setup();
      const theirs = await t.connect(t.other.id, "parent.b@school.example");
      await collect(t.access().searchMail(theirs.id, SEARCH, 25));
      await collect(t.access().searchMail(ADDRESS, SEARCH, 25));
      await collect(t.access().searchMail(theirs.id, `${SEARCH} (`, 25));

      const unset = await setup({ google: null });
      await collect(unset.access().searchMail((await unset.connect()).id, SEARCH, 25));

      expect(failures).toHaveLength(9);
      for (const error of failures) {
        const said = [error.message, error.cause instanceof Error ? error.cause.message : ""].join(" ");
        for (const secret of [ADDRESS, "parent.b@school.example", SEARCH, "teacher.q", REFRESH_TOKEN, ACCESS_TOKEN, "Quota"]) {
          expect(said).not.toContain(secret);
        }
      }
    });
  });
});
