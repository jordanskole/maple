import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { syncRooms } from "@maple/chat";
import { localFileStore, type FileStore } from "@maple/datasets";
import { createAutomation, createMember, createPrismaClient, ensureStarterRoles, saveAppointment } from "@maple/prisma";
import { foldChatEvents, type AppointmentContent, type Card, type ChatMessage, type Timing } from "@maple/schema";
import { v5 as uuidv5 } from "uuid";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { makeEvent } from "../../test/fixtures.js";
import type { ReactorInput } from "../run/types.js";
import { CLIENT_ID_NAMESPACE, createHouseholdAccess } from "./access.js";

const DETROIT = "America/Detroit";
const CARD: Card = { v: 1, blocks: [{ type: "heading", text: "Today" }] };
const KEY = "reactor-abc:action-0-postMessage";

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
  async function setup({ timeZone = DETROIT }: { timeZone?: string | null } = {}) {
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
    const access = (changes: Partial<ReactorInput> = {}) => createHouseholdAccess({ prisma, files }, { ...input, ...changes });
    /** The room as Parent B sees it. */
    const messages = async (): Promise<ChatMessage[]> => {
      const { rooms } = await syncRooms({ prisma, store: files }, { id: other.id, kind: "member", householdId }, {});
      return foldChatEvents(rooms.find((room) => room.id === roomId)!.page!.events);
    };
    return { householdId, author, other, roomId, automation, input, access, messages, versionId: id };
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
});
