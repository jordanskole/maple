import { randomUUID } from "node:crypto";
import { createMember, createPrismaClient } from "@maple/prisma";
import { registries } from "@maple/library";
import { ApiErrorBodySchema, AutomationDetailSchema, AutomationSummarySchema, SaveAutomationResponseSchema } from "@maple/schema";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { createApi } from "../shared/api.js";
import { testIdentityOf } from "../shared/test-identity.js";
import { AUTOMATION_ROUTES } from "./routes.js";
import { testHouseholds } from "./test-household.js";

const CONFIG = {
  trigger: { eventType: "Core.Schedule.Fired", time: "08:00", timeZone: "America/Chicago" },
  actions: [{ order: 0, action: { type: "getForecast", place: "Chicago, IL" } }],
};
const EVERY_DAY = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];

describe.skipIf(!process.env.DATABASE_URL)("the automations API (local Postgres)", () => {
  const prisma = createPrismaClient();
  const households = testHouseholds(prisma);
  const putSchedule = vi.fn();
  const deleteSchedule = vi.fn();
  const startRun = vi.fn();
  const app = createApi(AUTOMATION_ROUTES, {
    prisma,
    putSchedule,
    deleteSchedule,
    startRun,
    identityOf: testIdentityOf,
  });
  let home: Awaited<ReturnType<typeof households.create>>;
  let logged: ReturnType<typeof vi.spyOn>;

  const send = (method: string, path: string, body?: unknown, memberId = home.parentId) =>
    app.request(path, {
      method,
      headers: { "x-test-member": memberId, "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  const save = async (config: unknown = CONFIG) => {
    const res = await send("POST", "/v1/automations", { name: "Morning weather", config });
    return { res, body: SaveAutomationResponseSchema.parse(await res.json()) };
  };
  const errorOf = async (res: Response) => ApiErrorBodySchema.parse(await res.json()).error;
  const rowOf = (id: string) => prisma.automationDefinition.findUniqueOrThrow({ where: { id } });
  /** An automation the API would not save: its trigger is one the shipped libraries don't have. */
  const testAutomation = async (enabled: boolean) =>
    (
      await prisma.automationDefinition.create({
        data: {
          householdId: home.id,
          name: "Test: notes",
          enabled,
          createdById: home.parentId,
          versions: { create: { version: 1, config: { trigger: { eventType: "Maple.Test.Triggered" }, actions: CONFIG.actions } } },
        },
      })
    ).id;

  beforeAll(async () => void (home = await households.create()));
  afterAll(async () => {
    await households.cleanUp();
    await prisma.$disconnect();
  });
  beforeEach(() => {
    for (const fake of [putSchedule, deleteSchedule, startRun]) fake.mockReset().mockResolvedValue(undefined);
    logged = vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => vi.restoreAllMocks());

  describe("saving", () => {
    it("saves version 1 with every default filled in, and switches it on", async () => {
      const { res, body } = await save();
      expect(res.status).toBe(201);
      expect(body).toMatchObject({ automation: { name: "Morning weather", enabled: true, version: 1 }, switchOnError: null });
      expect(body.automation.config).toEqual({
        trigger: { ...CONFIG.trigger, days: EVERY_DAY },
        actions: [{ order: 0, action: { type: "getForecast", place: "Chicago, IL", units: "fahrenheit" } }],
      });
      expect(putSchedule.mock.calls).toEqual([[body.automation.id, { time: "08:00", days: EVERY_DAY, timeZone: "America/Chicago" }]]);
      const row = await rowOf(body.automation.id);
      expect(row).toMatchObject({ householdId: home.id, enabled: true, createdById: home.parentId, createdByMemberId: home.parentId });
      expect(row.enabledAt).not.toBeNull();
    });

    it("a saved automation has its own principal, and its version names who saved it", async () => {
      const { body } = await save();
      const row = await prisma.automationDefinition.findUniqueOrThrow({
        where: { id: body.automation.id },
        include: { principal: { include: { rooms: true } }, versions: true },
      });
      expect(row.principal).toMatchObject({ kind: "automation", householdId: home.id, rooms: [] });
      expect(row.versions).toMatchObject([{ version: 1, createdById: home.parentId }]);
    });

    it("keeps the automation, off, when the schedule is refused", async () => {
      putSchedule.mockRejectedValue(new Error("secret AWS detail"));
      const { res, body } = await save();
      expect(res.status).toBe(201);
      expect(body.automation.enabled).toBe(false);
      expect(body.switchOnError).toBe("Saved, but it couldn't be switched on. Try again in a moment.");
      expect(logged).toHaveBeenCalled();
      expect(await rowOf(body.automation.id)).toMatchObject({ enabled: false, enabledAt: null });
    });

    it("refuses a config that isn't valid, and saves nothing", async () => {
      const before = await prisma.automationDefinition.count({ where: { householdId: home.id } });
      const config = { ...CONFIG, actions: [{ order: 0, action: { type: "getForecast", place: "" } }] };
      const res = await send("POST", "/v1/automations", { name: "x", config });
      expect(res.status).toBe(400);
      expect(await errorOf(res)).toMatchObject({
        code: "VALIDATION_ERROR",
        details: [{ path: "config", message: expect.stringContaining("Enter a place") }],
      });
      expect(await prisma.automationDefinition.count({ where: { householdId: home.id } })).toBe(before);
    });
  });

  describe("saving one that posts", () => {
    const post = (order: number, room: string) => ({ order, action: { type: "postMessage", room, text: "Good morning" } });
    const posting = (...actions: ReturnType<typeof post>[]) => ({ name: "Morning brief", config: { ...CONFIG, actions } });
    const room = async (visibility: "public" | "private", memberIds: string[] = [], householdId = home.id) =>
      (
        await prisma.room.create({
          data: { householdId, name: "Family", visibility, members: { create: memberIds.map((principalId) => ({ principalId })) } },
        })
      ).id;
    const roomsOf = async (res: Response) => {
      const { automation } = SaveAutomationResponseSchema.parse(await res.json());
      const row = await prisma.automationDefinition.findUniqueOrThrow({ where: { id: automation.id }, include: { principal: { include: { rooms: true } } } });
      return row.principal!.rooms.map(({ roomId }) => roomId).sort();
    };
    const refusal = (order: number) => ({ path: "config", message: `Action at order ${order} (postMessage): you can't post in that room` });

    it("joins the automation to each room once: a private one the saver is in, and a public one they are not", async () => {
      const [family, open] = [await room("private", [home.parentId]), await room("public")];
      // A UUID may be written in capitals; it is still the same room.
      const res = await send("POST", "/v1/automations", posting(post(0, family), post(1, open), post(2, family.toUpperCase())));
      expect(res.status).toBe(201);
      expect(await roomsOf(res)).toEqual([family, open].sort());
    });

    it("refuses every step whose room the saver can't read, and saves nothing", async () => {
      const other = await households.create();
      const before = await prisma.principal.count({ where: { householdId: home.id } });
      const closed = await room("private", [home.kidId]);
      const theirs = await room("public", [], other.id);
      const family = await room("private", [home.parentId]);
      const res = await send("POST", "/v1/automations", posting(post(0, closed), post(1, family), post(2, theirs), post(3, randomUUID())));
      expect(res.status).toBe(400);
      expect(await errorOf(res)).toMatchObject({ code: "VALIDATION_ERROR", details: [refusal(0), refusal(2), refusal(3)] });
      expect(await prisma.principal.count({ where: { householdId: home.id } })).toBe(before);
      expect(putSchedule).not.toHaveBeenCalled();
    });

    it("refuses without create:message@self", async () => {
      const role = await prisma.role.create({ data: { householdId: home.id, name: "quiet", permissions: ["create:automation@household"] } });
      const quiet = (await createMember(prisma, { householdId: home.id, displayName: "Quiet", roleIds: [role.id] })).id;
      const open = await room("public");
      expect((await send("POST", "/v1/automations", posting(post(0, open)), quiet)).status).toBe(403);
      expect((await send("POST", "/v1/automations", { name: "Morning weather", config: CONFIG }, quiet)).status).toBe(201);
    });
  });

  describe("saving one that reads mail", () => {
    const reading = (...mailboxes: string[]) => ({
      name: "School mail",
      config: {
        ...CONFIG,
        actions: mailboxes.map((mailbox, order) =>
          order % 2 === 0 ? { order, action: { type: "getNewEmail", mailbox } } : { order, action: { type: "searchEmail", mailbox, query: "from:school.example" } },
        ),
      },
    });
    const mailbox = async (memberId: string, disconnected = false) =>
      (
        await prisma.mailbox.create({
          data: { memberId, provider: "gmail", address: `${randomUUID()}@example.com`, disconnectedAt: disconnected ? new Date() : null },
        })
      ).id;
    const refusal = (order: number, type: string) => ({ path: "config", message: `Action at order ${order} (${type}): choose one of your own mailboxes` });

    it("saves with the saver's own connected mailbox, one that needs reconnecting included", async () => {
      const own = await mailbox(home.parentId);
      const stale = await prisma.mailbox.update({ where: { id: await mailbox(home.parentId) }, data: { needsReconnect: true } });
      const res = await send("POST", "/v1/automations", reading(own, stale.id));
      expect(res.status).toBe(201);
    });

    it("refuses saving with someone else's mailbox, in the same words as a missing one", async () => {
      const other = await households.create();
      const before = await prisma.automationDefinition.count({ where: { householdId: home.id } });
      const kids = await mailbox(home.kidId);
      const theirs = await mailbox(other.parentId);
      const own = await mailbox(home.parentId);
      const gone = await mailbox(home.parentId, true);
      const res = await send("POST", "/v1/automations", reading(kids, own, theirs, randomUUID(), gone));
      expect(res.status).toBe(400);
      expect(await errorOf(res)).toMatchObject({
        code: "VALIDATION_ERROR",
        details: [refusal(0, "getNewEmail"), refusal(2, "getNewEmail"), refusal(3, "searchEmail"), refusal(4, "getNewEmail")],
      });
      // Nothing in the refusal says whose it was, or its address.
      expect(JSON.stringify(await errorOf(await send("POST", "/v1/automations", reading(theirs))))).not.toMatch(/example\.com|parent|kid/i);
      expect(await prisma.automationDefinition.count({ where: { householdId: home.id } })).toBe(before);
      expect(putSchedule).not.toHaveBeenCalled();
    });

    it("a kid can't save a mail step", async () => {
      expect((await send("POST", "/v1/automations", reading(await mailbox(home.kidId)), home.kidId)).status).toBe(403);
      // Nor can someone who may make automations but not read mail, even with a mailbox of their own.
      const role = await prisma.role.create({ data: { householdId: home.id, name: "mail-less maker", permissions: ["create:automation@household"] } });
      const maker = (await createMember(prisma, { householdId: home.id, displayName: "Mail-less maker", roleIds: [role.id] })).id;
      expect((await send("POST", "/v1/automations", reading(await mailbox(maker)), maker)).status).toBe(403);
      expect((await send("POST", "/v1/automations", { name: "Morning weather", config: CONFIG }, maker)).status).toBe(201);
    });
  });

  describe("switching", () => {
    it("on: sets the schedule, then the row", async () => {
      putSchedule.mockRejectedValueOnce(new Error("refused"));
      const { id } = (await save()).body.automation;
      putSchedule.mockImplementation(async () => expect((await rowOf(id)).enabled).toBe(false));
      const res = await send("PATCH", `/v1/automations/${id}`, { enabled: true });
      expect(res.status).toBe(200);
      expect(AutomationDetailSchema.parse(await res.json()).enabled).toBe(true);
      expect((await rowOf(id)).enabledAt).not.toBeNull();
    });

    it("on: stays off when the schedule is refused", async () => {
      putSchedule.mockRejectedValue(new Error("refused"));
      const { id } = (await save()).body.automation;
      const res = await send("PATCH", `/v1/automations/${id}`, { enabled: true });
      expect(res.status).toBe(500);
      expect((await errorOf(res)).message).toBe("It couldn't be switched on. Try again in a moment.");
      expect((await rowOf(id)).enabled).toBe(false);
    });

    it("on again: keeps the time it was first switched on", async () => {
      const { id } = (await save()).body.automation;
      const { enabledAt } = await rowOf(id);
      await send("PATCH", `/v1/automations/${id}`, { enabled: true });
      expect((await rowOf(id)).enabledAt).toEqual(enabledAt);
    });

    it("off: sets the row, then deletes the schedule, and a failed delete is only logged", async () => {
      const { id } = (await save()).body.automation;
      deleteSchedule.mockImplementation(async () => {
        expect((await rowOf(id)).enabled).toBe(false);
        throw new Error("refused");
      });
      const res = await send("PATCH", `/v1/automations/${id}`, { enabled: false });
      expect(res.status).toBe(200);
      expect(deleteSchedule).toHaveBeenCalledExactlyOnceWith(id);
      expect(logged).toHaveBeenCalled();
      expect((await rowOf(id)).enabled).toBe(false);
    });

    it("off: works on a schedule whose settings are no longer valid", async () => {
      const { id } = (await save()).body.automation;
      await prisma.automationVersion.updateMany({ where: { definitionId: id }, data: { config: { ...CONFIG, trigger: { eventType: "Core.Schedule.Fired", time: "8 o'clock" } } } });
      const res = await send("PATCH", `/v1/automations/${id}`, { enabled: false });
      expect(res.status).toBe(200);
      expect((await rowOf(id)).enabled).toBe(false);
      expect(deleteSchedule).toHaveBeenCalledExactlyOnceWith(id);
    });

    it("on and off at the same moment: ends on with a schedule, or off without one", async () => {
      const { id } = (await save()).body.automation;
      await send("PATCH", `/v1/automations/${id}`, { enabled: false });
      let scheduled = false;
      let release = () => {};
      const held = new Promise<void>((resolve) => (release = resolve));
      putSchedule.mockImplementation(async () => {
        scheduled = true;
        await held;
      });
      deleteSchedule.mockImplementation(async () => void (scheduled = false));

      const on = send("PATCH", `/v1/automations/${id}`, { enabled: true });
      await vi.waitFor(() => expect(scheduled).toBe(true));
      const off = send("PATCH", `/v1/automations/${id}`, { enabled: false });
      // Long enough for switching off to get as far as it can.
      await new Promise((resolve) => setTimeout(resolve, 200));
      release();
      expect([(await on).status, (await off).status]).toEqual([200, 200]);
      expect((await rowOf(id)).enabled).toBe(scheduled);
    });

    it("touches no schedule when the trigger isn't one", async () => {
      const id = await testAutomation(false);
      for (const enabled of [true, false]) {
        const res = await send("PATCH", `/v1/automations/${id}`, { enabled });
        expect(res.status).toBe(200);
        expect((await rowOf(id)).enabled).toBe(enabled);
      }
      expect(putSchedule).not.toHaveBeenCalled();
      expect(deleteSchedule).not.toHaveBeenCalled();
    });
  });

  describe("running now", () => {
    it("starts one run, on or off", async () => {
      const { id } = (await save()).body.automation;
      await send("PATCH", `/v1/automations/${id}`, { enabled: false });
      const res = await send("POST", `/v1/automations/${id}/runs`);
      expect(res.status).toBe(202);
      expect(await res.json()).toEqual({});
      expect(startRun).toHaveBeenCalledExactlyOnceWith({ automationId: id, manualRunId: expect.stringMatching(/^[0-9a-f-]{36}$/) });
    });

    it("says no when the automation isn't on a schedule, rather than doing nothing", async () => {
      const res = await send("POST", `/v1/automations/${await testAutomation(true)}/runs`);
      expect(res.status).toBe(409);
      expect(startRun).not.toHaveBeenCalled();
    });
  });

  describe("reading", () => {
    it("lists each automation with its latest run, if any", async () => {
      const own = await households.create();
      const create = async (name: string) =>
        prisma.automationDefinition.create({
          data: { householdId: own.id, name, createdById: own.parentId, versions: { create: { version: 1, config: CONFIG } } },
          include: { versions: true },
        });
      const [ran, never] = [await create("ran"), await create("never")];
      for (const [day, status] of [["10", "done"], ["11", "failed"]]) {
        await prisma.automationInstance.create({
          data: {
            definitionId: ran.id,
            versionId: ran.versions[0]!.id,
            householdId: own.id,
            triggerEventId: day!,
            snapshot: {},
            status: status!,
            executionName: day!,
            runId: day!,
            createdAt: new Date(`2026-12-${day}T14:00:00Z`),
          },
        });
      }
      const res = await send("GET", "/v1/automations", undefined, own.parentId);
      const list = z.array(AutomationSummarySchema).parse(await res.json());
      expect(list.map(({ name, lastRun }) => ({ name, lastRun }))).toEqual([
        { name: "never", lastRun: null },
        { name: "ran", lastRun: { status: "failed", startedAt: "2026-12-11T14:00:00.000Z" } },
      ]);
      expect(list[0]!.id).toBe(never.id);
    });

    it("shows one, even with a trigger the libraries no longer have", async () => {
      const res = await send("GET", `/v1/automations/${await testAutomation(true)}`);
      expect(AutomationDetailSchema.parse(await res.json())).toMatchObject({ name: "Test: notes", config: { trigger: { eventType: "Maple.Test.Triggered" } } });
    });
  });

  describe("who may", () => {
    const requests = (id: string): Array<[string, string, unknown?]> => [
      ["GET", `/v1/automations/${id}`],
      ["PATCH", `/v1/automations/${id}`, { enabled: false }],
      ["POST", `/v1/automations/${id}/runs`],
    ];

    it("a kid may do none of it", async () => {
      const { id } = (await save()).body.automation;
      for (const [method, path, body] of [...requests(id), ["GET", "/v1/automations"], ["POST", "/v1/automations", { name: "x", config: CONFIG }]] as const) {
        expect((await send(method, path, body, home.kidId)).status, `${method} ${path}`).toBe(403);
      }
    });

    it("someone who can only read can't change or run anything", async () => {
      const { id } = (await save()).body.automation;
      const role = await prisma.role.create({ data: { householdId: home.id, name: "reader", permissions: ["read:automation@household"] } });
      const reader = (await createMember(prisma, { householdId: home.id, displayName: "Reader", roleIds: [role.id] })).id;
      const statuses = [];
      for (const [method, path, body] of requests(id)) statuses.push((await send(method, path, body, reader)).status);
      expect(statuses).toEqual([200, 403, 403]);
    });

    it("switching on and running need every action's own permission, as saving does; switching off doesn't", async () => {
      const { id } = (await save()).body.automation;
      const role = await prisma.role.create({ data: { householdId: home.id, name: "maker", permissions: ["read:automation@household", "create:automation@household"] } });
      const maker = (await createMember(prisma, { householdId: home.id, displayName: "Maker", roleIds: [role.id] })).id;
      const statuses = async () => [
        (await send("PATCH", `/v1/automations/${id}`, { enabled: true }, maker)).status,
        (await send("POST", `/v1/automations/${id}/runs`, undefined, maker)).status,
        (await send("PATCH", `/v1/automations/${id}`, { enabled: false }, maker)).status,
      ];
      expect(await statuses()).toEqual([200, 202, 200]);
      const forecast = registries.actions.get("getForecast")!;
      vi.spyOn(registries.actions as Map<string, typeof forecast>, "get").mockReturnValue({ ...forecast, permission: "create:member@household" });
      expect(await statuses()).toEqual([403, 403, 200]);
    });

    it("another household's automation, or an id that isn't one, is not found", async () => {
      const other = await households.create();
      const { id } = (await save()).body.automation;
      for (const target of [id, randomUUID(), "not-a-uuid"]) {
        for (const [method, path, body] of requests(target)) {
          const res = await send(method, path, body, other.parentId);
          expect(res.status, `${method} ${path}`).toBe(404);
        }
      }
      expect((await rowOf(id)).enabled).toBe(true);
      expect(startRun).not.toHaveBeenCalled();
    });
  });
});
