import { randomUUID } from "node:crypto";
import type { AppointmentContent, AppointmentStatus } from "@maple/schema";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { AppointmentConflict, appointmentSavedBy, findAppointment, HouseholdNeedsTimeZone, listAppointments, saveAppointment } from "./appointments.js";
import { createPrismaClient } from "./index.js";
import { createApp } from "./apps.js";
import { createAutomation } from "./automations.js";
import { createMember, ensureStarterRoles } from "./members.js";

describe.skipIf(!process.env.DATABASE_URL)("appointments (local Postgres)", () => {
  const prisma = createPrismaClient();
  const householdIds: string[] = [];

  type Household = { id: string; parentId: string; kidId: string };

  async function newHousehold(timeZone: string | null = "America/Detroit"): Promise<Household> {
    const household = await prisma.household.create({ data: { name: `Test household ${randomUUID()}`, timeZone } });
    householdIds.push(household.id);
    await ensureStarterRoles(prisma, household.id);
    const roles = await prisma.role.findMany({ where: { householdId: household.id } });
    const roleId = (name: string) => roles.find((role) => role.name === name)!.id;
    const parent = await createMember(prisma, { householdId: household.id, displayName: "Parent A", roleIds: [roleId("parent")] });
    const kid = await createMember(prisma, { householdId: household.id, displayName: "Kid 1", roleIds: [roleId("kid")] });
    return { id: household.id, parentId: parent.id, kidId: kid.id };
  }

  function concert(h: Household, status: AppointmentStatus = "confirmed"): AppointmentContent {
    return {
      title: "Winter concert",
      description: null,
      location: null,
      url: "https://school.example/concert",
      timing: { kind: "timed", start: "2026-12-18T18:00", end: "2026-12-18T19:30", timeZone: "America/Detroit" },
      status,
      memberIds: [h.kidId],
      extensions: { school: { kind: "event", parentAttendance: "required" } },
    };
  }

  const add = (h: Household, content: AppointmentContent) =>
    saveAppointment(prisma, { householdId: h.id, createdById: h.parentId, content });
  const change = (h: Household, id: string, fromVersion: number, content: AppointmentContent) =>
    saveAppointment(prisma, { householdId: h.id, createdById: h.parentId, content, change: { id, fromVersion } });
  const versionsIn = async (h: Household) =>
    prisma.appointmentVersion.count({ where: { appointment: { householdId: h.id } } });

  beforeAll(async () => {
    // Fail early when the migration has not been applied.
    await prisma.appointment.count();
  });

  afterAll(async () => {
    const where = { householdId: { in: householdIds } };
    await prisma.appointmentVersion.updateMany({ where: { appointment: where }, data: { appId: null } });
    await prisma.app.deleteMany({ where });
    await prisma.automationVersion.deleteMany({ where: { definition: where } });
    await prisma.automationDefinition.deleteMany({ where });
    await prisma.agent.deleteMany({ where });
    await prisma.appointmentVersionMember.deleteMany({ where: { version: { appointment: where } } });
    await prisma.appointmentVersion.deleteMany({ where: { appointment: where } });
    await prisma.appointment.deleteMany({ where });
    await prisma.room.deleteMany({ where });
    await prisma.memberRole.deleteMany({ where: { member: where } });
    await prisma.member.deleteMany({ where });
    await prisma.principal.deleteMany({ where });
    await prisma.role.deleteMany({ where });
    await prisma.household.deleteMany({ where: { id: { in: householdIds } } });
    await prisma.$disconnect();
  });

  it("adds an appointment as version 1, and finds it again", async () => {
    const h = await newHousehold();
    const { appointment, becameConfirmed } = await add(h, concert(h));
    expect(appointment).toEqual({ ...concert(h), id: expect.any(String), version: 1 });
    expect(becameConfirmed).toBe(true);
    expect(await findAppointment(prisma, h.id, appointment.id)).toEqual(appointment);
  });

  it("changes it as version 2 and leaves version 1 as it was", async () => {
    const h = await newHousehold();
    const { appointment } = await add(h, concert(h));
    const moved = { ...concert(h), timing: { ...concert(h).timing, start: "2026-12-19T18:00", end: "2026-12-19T19:30" } };
    const second = await change(h, appointment.id, 1, moved);
    expect(second.appointment).toEqual({ ...moved, id: appointment.id, version: 2 });
    expect(await findAppointment(prisma, h.id, appointment.id)).toEqual(second.appointment);
    const first = await prisma.appointmentVersion.findUniqueOrThrow({
      where: { appointmentId_version: { appointmentId: appointment.id, version: 1 } },
    });
    expect(first.timing).toEqual(concert(h).timing);
  });

  it.each([
    [[], "confirmed", true],
    [[], "tentative", false],
    [["tentative"], "confirmed", true],
    [["confirmed"], "confirmed", false],
    [["confirmed", "cancelled"], "confirmed", true],
  ] as const)("after %j, saving %s says becameConfirmed is %s", async (before, status, expected) => {
    const h = await newHousehold();
    let id: string | undefined;
    let version = 0;
    for (const s of before) {
      const saved = id ? await change(h, id, version, concert(h, s)) : await add(h, concert(h, s));
      id = saved.appointment.id;
      version = saved.appointment.version;
    }
    const saved = id ? await change(h, id, version, concert(h, status)) : await add(h, concert(h, status));
    expect(saved.becameConfirmed).toBe(expected);
  });

  it("tells the second of two changes made from the same version that it changed, and keeps the first", async () => {
    const h = await newHousehold();
    const { appointment } = await add(h, concert(h));
    const results = await Promise.allSettled([
      change(h, appointment.id, 1, { ...concert(h), title: "Winter concert (gym)" }),
      change(h, appointment.id, 1, { ...concert(h), title: "Winter concert (auditorium)" }),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const rejected = results.filter((r) => r.status === "rejected");
    expect(rejected).toHaveLength(1);
    expect((rejected[0] as PromiseRejectedResult).reason).toBeInstanceOf(AppointmentConflict);
    expect(await versionsIn(h)).toBe(2);
  });

  it("refuses a member, a creator or an appointment from another household, and writes nothing", async () => {
    const h = await newHousehold();
    const other = await newHousehold();
    const theirs = (await add(other, concert(other))).appointment;
    await expect(add(h, { ...concert(h), memberIds: [other.kidId] })).rejects.toThrow();
    await expect(saveAppointment(prisma, { householdId: h.id, createdById: other.parentId, content: concert(h) })).rejects.toThrow();
    await expect(change(h, theirs.id, 1, concert(h))).rejects.toThrow();
    expect(await versionsIn(h)).toBe(0);
    expect(await versionsIn(other)).toBe(1);
    expect(await findAppointment(prisma, h.id, theirs.id)).toBeNull();
  });

  it("refuses a member listed twice, and writes nothing", async () => {
    const h = await newHousehold();
    await expect(add(h, { ...concert(h), memberIds: [h.kidId, h.kidId] })).rejects.toThrow(/each member once/);
    expect(await versionsIn(h)).toBe(0);
  });

  it("says there is no such appointment for an id that is not a UUID, instead of a database error", async () => {
    const h = await newHousehold();
    await expect(change(h, "not-a-uuid", 1, concert(h))).rejects.toMatchObject({ name: "AppointmentNotFound" });
  });

  it("refuses a change made from a version that is no longer the latest", async () => {
    const h = await newHousehold();
    const { appointment } = await add(h, concert(h));
    await change(h, appointment.id, 1, { ...concert(h), title: "Winter concert (gym)" });
    await expect(change(h, appointment.id, 1, { ...concert(h), title: "Winter concert (auditorium)" })).rejects.toBeInstanceOf(
      AppointmentConflict,
    );
    expect((await findAppointment(prisma, h.id, appointment.id))?.title).toBe("Winter concert (gym)");
  });

  it("refuses content that does not parse, and writes nothing", async () => {
    const h = await newHousehold();
    const backwards = { ...concert(h), timing: { ...concert(h).timing, end: "2026-12-18T17:00" } };
    await expect(add(h, backwards)).rejects.toThrow();
    expect(await versionsIn(h)).toBe(0);
  });

  it("refuses an appointment for a household with no time zone yet, and writes nothing", async () => {
    const h = await newHousehold(null);
    await expect(add(h, concert(h))).rejects.toBeInstanceOf(HouseholdNeedsTimeZone);
    expect(await versionsIn(h)).toBe(0);
    expect(await prisma.appointment.count({ where: { householdId: h.id } })).toBe(0);
  });
  it("treats a stored zone that is not a real zone like no zone, and writes nothing", async () => {
    const h = await newHousehold("Mars/Base");
    await expect(add(h, concert(h))).rejects.toBeInstanceOf(HouseholdNeedsTimeZone);
    expect(await versionsIn(h)).toBe(0);
  });

  describe("who an appointment names, and what it keeps", () => {
    const removed = (memberId: string) => prisma.member.update({ where: { id: memberId }, data: { removedAt: new Date() } });

    it("refuses a removed member on a new appointment", async () => {
      const h = await newHousehold();
      await removed(h.kidId);
      await expect(add(h, concert(h))).rejects.toMatchObject({ name: "AppointmentMembersRefused", memberIds: [h.kidId] });
      expect(await versionsIn(h)).toBe(0);
    });

    it("keeps a removed member an appointment already names, so it can still be cancelled", async () => {
      const h = await newHousehold();
      const { appointment } = await add(h, concert(h));
      await removed(h.kidId);
      const { appointment: cancelled } = await change(h, appointment.id, 1, concert(h, "cancelled"));
      expect(cancelled.memberIds).toEqual([h.kidId]);
    });

    it("refuses a removed member a change adds", async () => {
      const h = await newHousehold();
      const { appointment } = await add(h, { ...concert(h), memberIds: [] });
      await removed(h.kidId);
      await expect(change(h, appointment.id, 1, concert(h))).rejects.toMatchObject({
        name: "AppointmentMembersRefused",
        memberIds: [h.kidId],
      });
    });

    it("refuses a member from another household by name", async () => {
      const h = await newHousehold();
      const other = await newHousehold();
      await expect(add(h, { ...concert(h), memberIds: [other.kidId] })).rejects.toMatchObject({
        name: "AppointmentMembersRefused",
        memberIds: [other.kidId],
      });
    });

    it("says an unknown appointment is not found", async () => {
      const h = await newHousehold();
      await expect(change(h, "not-a-uuid", 1, concert(h))).rejects.toMatchObject({ name: "AppointmentNotFound" });
      await expect(change(h, randomUUID(), 1, concert(h))).rejects.toMatchObject({ name: "AppointmentNotFound" });
    });

    it("keeps the stored extensions, even keys this build doesn't know", async () => {
      const h = await newHousehold();
      const school = { kind: "conference", parentAttendance: "required" } as const;
      const { appointment } = await add(h, { ...concert(h), extensions: { school } });
      // A later release's key, written straight to the row.
      await prisma.$executeRaw`UPDATE "AppointmentVersion" SET "extensions" = "extensions" || '{"later":{"x":1}}'::jsonb WHERE "appointmentId" = ${appointment.id}::uuid`;
      const { appointment: next } = await saveAppointment(prisma, {
        householdId: h.id,
        createdById: h.parentId,
        content: { ...concert(h), title: "Conference (moved)", extensions: {} },
        change: { id: appointment.id, fromVersion: 1, keepExtensions: true },
      });
      expect(next.extensions.school).toEqual(school);
      const [row] = await prisma.$queryRaw<{ extensions: { later?: { x: number } } }[]>`
        SELECT "extensions" FROM "AppointmentVersion" WHERE "appointmentId" = ${appointment.id}::uuid AND "version" = 2`;
      expect(row!.extensions).toMatchObject({ later: { x: 1 } });
    });
  });

  describe("who saved a version", () => {
    const register = (h: Household) =>
      createApp(prisma, {
        householdId: h.id,
        name: "Hearth",
        clientId: `client-${randomUUID()}`,
        redirectUrls: ["https://hearth.example/callback"],
        scopes: ["update:calendar@household"],
        createdById: h.parentId,
      });

    it("names the person and the app a version was saved through, and the person alone otherwise", async () => {
      const h = await newHousehold();
      const app = await register(h);
      const { appointment } = await saveAppointment(prisma, { householdId: h.id, createdById: h.parentId, content: concert(h), appId: app.id });
      expect(await appointmentSavedBy(prisma, appointment.id, 1)).toEqual({ name: "Parent A", appName: "Hearth" });

      const plain = await add(h, concert(h));
      expect(await appointmentSavedBy(prisma, plain.appointment.id, 1)).toEqual({ name: "Parent A", appName: null });
    });

    it("refuses another household's app and writes nothing, but accepts a removed app of its own household", async () => {
      const h = await newHousehold();
      const other = await newHousehold();
      const theirs = await register(other);
      await expect(
        saveAppointment(prisma, { householdId: h.id, createdById: h.parentId, content: concert(h), appId: theirs.id }),
      ).rejects.toThrow("An app that saves an appointment must be in its household");
      expect(await versionsIn(h)).toBe(0);

      const mine = await register(h);
      await prisma.app.update({ where: { id: mine.id }, data: { removedAt: new Date() } });
      const { appointment } = await saveAppointment(prisma, { householdId: h.id, createdById: h.parentId, content: concert(h), appId: mine.id });
      expect(await appointmentSavedBy(prisma, appointment.id, 1)).toEqual({ name: "Parent A", appName: "Hearth" });
    });

    it("says null for the app when a later change is made without it, and keeps the old version's", async () => {
      const h = await newHousehold();
      const app = await register(h);
      const { appointment } = await saveAppointment(prisma, { householdId: h.id, createdById: h.parentId, content: concert(h), appId: app.id });
      await change(h, appointment.id, 1, { ...concert(h), title: "Moved" });
      expect(await appointmentSavedBy(prisma, appointment.id, 2)).toEqual({ name: "Parent A", appName: null });
      expect(await appointmentSavedBy(prisma, appointment.id, 1)).toEqual({ name: "Parent A", appName: "Hearth" });
    });

    it("names an agent by its display name", async () => {
      const h = await newHousehold();
      const agent = await prisma.principal.create({ data: { kind: "agent", householdId: h.id } });
      await prisma.agent.create({ data: { id: agent.id, householdId: h.id, handle: "helper", displayName: "Helper", permissions: [] } });
      const { appointment } = await saveAppointment(prisma, { householdId: h.id, createdById: agent.id, content: concert(h) });
      expect(await appointmentSavedBy(prisma, appointment.id, 1)).toEqual({ name: "Helper", appName: null });
    });

    it("names an automation by its name", async () => {
      const h = await newHousehold();
      const config = { trigger: { eventType: "Maple.Test.Triggered" }, actions: [{ order: 0, action: { type: "logNote", text: "hi" } }] };
      const automation = await createAutomation(prisma, { householdId: h.id, name: "Weekly planner", createdById: h.parentId, config, roomIds: [] });
      const { appointment } = await saveAppointment(prisma, { householdId: h.id, createdById: automation.principalId, content: concert(h) });
      expect(await appointmentSavedBy(prisma, appointment.id, 1)).toEqual({ name: "Weekly planner", appName: null });
    });
  });

  describe("listing", () => {
    const at = (h: Household, title: string, timing: AppointmentContent["timing"], status: AppointmentStatus = "confirmed") =>
      add(h, { ...concert(h), title, timing, status }).then((saved) => saved.appointment);
    const titles = (list: { title: string }[]) => list.map((a) => a.title);

    it("lists a break on the days it covers, and not after", async () => {
      const h = await newHousehold();
      await at(h, "Winter break", { kind: "allDay", start: "2026-12-22", endInclusive: "2027-01-02" });
      expect(titles(await listAppointments(prisma, h.id, { from: "2026-12-28", to: "2026-12-29" }))).toEqual(["Winter break"]);
      expect(await listAppointments(prisma, h.id, { from: "2027-01-03", to: "2027-01-09" })).toEqual([]);
    });

    it("lists a moved appointment only on its new date", async () => {
      const h = await newHousehold();
      const zone = "America/Detroit";
      const first = await at(h, "Dentist", { kind: "timed", start: "2026-12-14T09:00", end: null, timeZone: zone });
      await change(h, first.id, 1, { ...concert(h), title: "Dentist", timing: { kind: "timed", start: "2026-12-21T09:00", end: null, timeZone: zone } });
      expect(await listAppointments(prisma, h.id, { from: "2026-12-14", to: "2026-12-14" })).toEqual([]);
      const moved = await listAppointments(prisma, h.id, { from: "2026-12-21", to: "2026-12-21" });
      expect(moved.map((a) => [a.title, a.version])).toEqual([["Dentist", 2]]);
    });

    it("leaves out tentative and cancelled ones unless asked for them", async () => {
      const h = await newHousehold();
      const day = { kind: "allDay", start: "2026-12-18", endInclusive: "2026-12-18" } as const;
      await at(h, "Confirmed", day);
      await at(h, "Tentative", day, "tentative");
      await at(h, "Cancelled", day, "cancelled");
      const range = { from: "2026-12-18", to: "2026-12-18" };
      expect(titles(await listAppointments(prisma, h.id, range))).toEqual(["Confirmed"]);
      expect(titles(await listAppointments(prisma, h.id, { ...range, statuses: ["tentative"] }))).toEqual(["Tentative"]);
    });

    it("puts the day's all-day and time-TBD ones first, then by when they start, then by title", async () => {
      const h = await newHousehold();
      const zone = "America/Detroit";
      await at(h, "Seven in Detroit", { kind: "timed", start: "2026-12-18T19:00", end: null, timeZone: zone });
      // 6pm in Los Angeles is 9pm in Detroit: later, though its clock says earlier.
      await at(h, "Six in Los Angeles", { kind: "timed", start: "2026-12-18T18:00", end: null, timeZone: "America/Los_Angeles" });
      await at(h, "B at nine", { kind: "timed", start: "2026-12-18T09:00", end: null, timeZone: zone });
      await at(h, "A at nine", { kind: "timed", start: "2026-12-18T09:00", end: null, timeZone: zone });
      await at(h, "Picture day", { kind: "timeTbd", date: "2026-12-18", timeZone: zone });
      await at(h, "Spirit week", { kind: "allDay", start: "2026-12-14", endInclusive: "2026-12-18" });
      expect(titles(await listAppointments(prisma, h.id, { from: "2026-12-18", to: "2026-12-18" }))).toEqual([
        "Spirit week",
        "Picture day",
        "A at nine",
        "B at nine",
        "Seven in Detroit",
        "Six in Los Angeles",
      ]);
    });

    it("lists nothing, rather than failing, for a household whose stored zone is not a real zone, and says which by id", async () => {
      const h = await newHousehold();
      await at(h, "Winter break", { kind: "allDay", start: "2026-12-22", endInclusive: "2027-01-02" });
      await prisma.household.update({ where: { id: h.id }, data: { timeZone: "Mars/Base" } });
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
      try {
        expect(await listAppointments(prisma, h.id, { from: "2026-12-22", to: "2026-12-22" })).toEqual([]);
        expect(warn).toHaveBeenCalledTimes(1);
        expect(warn.mock.calls[0]!.join(" ")).toContain(h.id);
      } finally {
        warn.mockRestore();
      }
    });
    it("lists an appointment that ends on the first day asked for, or starts on the last, and not one a day outside", async () => {
      const h = await newHousehold();
      const day = (date: string) => ({ kind: "allDay", start: date, endInclusive: date }) as const;
      await at(h, "Ends on the first day", { kind: "allDay", start: "2026-12-14", endInclusive: "2026-12-15" });
      await at(h, "Starts on the last day", { kind: "allDay", start: "2026-12-17", endInclusive: "2026-12-18" });
      await at(h, "The day before", day("2026-12-14"));
      await at(h, "The day after", day("2026-12-18"));
      expect(titles(await listAppointments(prisma, h.id, { from: "2026-12-15", to: "2026-12-17" }))).toEqual([
        "Ends on the first day",
        "Starts on the last day",
      ]);
    });
    it("never lists another household's appointments", async () => {
      const h = await newHousehold();
      const other = await newHousehold();
      await add(other, concert(other));
      expect(await listAppointments(prisma, h.id, { from: "2026-12-18", to: "2026-12-18" })).toEqual([]);
    });

    it("lists the rest when one stored appointment cannot be read, and says which by id only", async () => {
      const h = await newHousehold();
      const day = { kind: "allDay", start: "2026-12-18", endInclusive: "2026-12-18" } as const;
      const broken = await at(h, "Private title", day);
      await at(h, "Readable", day);
      await prisma.$executeRaw`UPDATE "AppointmentVersion" SET "timing" = '{}'::jsonb WHERE "appointmentId" = ${broken.id}::uuid`;
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
      try {
        expect(titles(await listAppointments(prisma, h.id, { from: "2026-12-18", to: "2026-12-18" }))).toEqual(["Readable"]);
        expect(warn).toHaveBeenCalledTimes(1);
        const said = warn.mock.calls[0]!.join(" ");
        expect(said).toContain(broken.id);
        expect(said).not.toContain("Private title");
      } finally {
        warn.mockRestore();
      }
    });
  });
});

