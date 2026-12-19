import { allowApp, createApp, createPrismaClient } from "@maple/prisma";
import {
  AppointmentListResponseSchema,
  AppointmentResponseSchema,
  APP_SCOPES,
  ApiErrorBodySchema,
  CalendarPeopleResponseSchema,
  type AppointmentContent,
} from "@maple/schema";
import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { testHouseholds } from "../automations/test-household.js";
import { createApi } from "../shared/api.js";
import { testIdentityOf } from "../shared/test-identity.js";
import { CALENDAR_ROUTES } from "./routes.js";

describe.skipIf(!process.env.DATABASE_URL)("the calendar API (local Postgres)", () => {
  const prisma = createPrismaClient();
  const households = testHouseholds(prisma);
  const app = createApi(CALENDAR_ROUTES, { prisma, identityOf: testIdentityOf });
  type Home = Awaited<ReturnType<typeof households.create>>;

  const send = (memberId: string, method: string, path: string, body?: unknown) =>
    app.request(path, {
      method,
      headers: { "x-test-member": memberId, "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  const errorOf = async (res: Response) => ApiErrorBodySchema.parse(await res.json()).error;

  const dentist = (home: Home, overrides: Partial<AppointmentContent> = {}): AppointmentContent => ({
    title: "Dentist",
    description: null,
    location: null,
    url: null,
    timing: { kind: "timed", start: "2026-12-18T15:30", end: "2026-12-18T16:30", timeZone: "America/Detroit" },
    status: "confirmed",
    memberIds: [home.kidId],
    extensions: {},
    ...overrides,
  });
  const add = async (home: Home, content: AppointmentContent) => {
    const res = await send(home.parentId, "POST", "/v1/calendar/appointments", content);
    expect(res.status).toBe(201);
    return AppointmentResponseSchema.parse(await res.json()).appointment;
  };
  const list = async (home: Home, from: string, to: string, memberId = home.parentId) => {
    const res = await send(memberId, "GET", `/v1/calendar/appointments?from=${from}&to=${to}`);
    expect(res.status).toBe(200);
    return AppointmentListResponseSchema.parse(await res.json());
  };
  const changeBody = (content: AppointmentContent, fromVersion: number) => {
    const { extensions: dropped, ...rest } = content;
    void dropped;
    return { fromVersion, content: rest };
  };

  afterAll(async () => {
    await households.cleanUp();
    await prisma.$disconnect();
  });

  it("a parent adds an appointment and a kid lists it with names", async () => {
    const home = await households.create();
    const added = await add(home, dentist(home));
    const listed = await list(home, "2026-12-18", "2026-12-18", home.kidId);
    expect(listed.timeZone).toBe("America/Detroit");
    expect(listed.appointments).toEqual([added]);
    expect(listed.members).toEqual([{ id: home.kidId, displayName: "kid", removed: false }]);

    const one = await send(home.kidId, "GET", `/v1/calendar/appointments/${added.id}`);
    expect(AppointmentResponseSchema.parse(await one.json()).appointment).toEqual(added);
  });

  it("a timed Los Angeles appointment at 10:30 PM lists on the next Detroit day", async () => {
    const home = await households.create();
    const timing = { kind: "timed", start: "2026-12-18T22:30", end: null, timeZone: "America/Los_Angeles" } as const;
    const late = await add(home, dentist(home, { title: "Call", timing }));
    expect((await list(home, "2026-12-18", "2026-12-18")).appointments).toEqual([]);
    expect((await list(home, "2026-12-19", "2026-12-19")).appointments).toEqual([late]);
  });

  it("an appointment from a zone 25 hours ahead lists on the household's day, two days earlier by its own clock", async () => {
    const home = await households.create({ timeZone: "Pacific/Pago_Pago" });
    const timing = { kind: "timed", start: "2026-12-19T00:30", end: null, timeZone: "Pacific/Kiritimati" } as const;
    const far = await add(home, dentist(home, { title: "Call", timing }));
    expect((await list(home, "2026-12-17", "2026-12-17")).appointments).toEqual([far]);
  });

  it("lists tentative, leaves cancelled out", async () => {
    const home = await households.create();
    const maybe = await add(home, dentist(home, { title: "Maybe", status: "tentative" }));
    await add(home, dentist(home, { title: "Off", status: "cancelled" }));
    expect((await list(home, "2026-12-18", "2026-12-18")).appointments).toEqual([maybe]);
  });

  it("cancelling a listed appointment takes it off the list, and it reads back cancelled", async () => {
    const home = await households.create();
    const added = await add(home, dentist(home));
    const path = `/v1/calendar/appointments/${added.id}`;
    const res = await send(home.parentId, "PUT", path, changeBody(dentist(home, { status: "cancelled" }), 1));
    expect(res.status).toBe(200);
    expect((await list(home, "2026-12-18", "2026-12-18")).appointments).toEqual([]);
    const read = AppointmentResponseSchema.parse(await (await send(home.parentId, "GET", path)).json()).appointment;
    expect(read).toMatchObject({ version: 2, status: "cancelled" });
  });

  it("a household with no zone lists nothing", async () => {
    const home = await households.create({ timeZone: null });
    expect(await list(home, "2026-12-18", "2026-12-18")).toEqual({ timeZone: null, appointments: [], members: [] });
  });

  it("a stored unknown zone lists nothing and is read as null", async () => {
    const home = await households.create();
    await add(home, dentist(home));
    await prisma.$executeRaw`UPDATE "Household" SET "timeZone" = 'Mars/Olympus' WHERE "id" = ${home.id}::uuid`;
    expect(await list(home, "2026-12-18", "2026-12-18")).toEqual({ timeZone: null, appointments: [], members: [] });
  });

  it("adding to a household with no zone is a 409", async () => {
    const home = await households.create({ timeZone: null });
    const res = await send(home.parentId, "POST", "/v1/calendar/appointments", dentist(home));
    expect(res.status).toBe(409);
    expect((await errorOf(res)).code).toBe("CONFLICT");
  });

  it("a change from an old version is a 409 CONFLICT", async () => {
    const home = await households.create();
    const added = await add(home, dentist(home));
    const path = `/v1/calendar/appointments/${added.id}`;
    expect(
      (await send(home.parentId, "PUT", path, changeBody(dentist(home, { title: "Dentist (moved)" }), 1))).status,
    ).toBe(200);
    const res = await send(home.parentId, "PUT", path, changeBody(dentist(home, { title: "Dentist (again)" }), 1));
    expect(res.status).toBe(409);
    expect(await errorOf(res)).toMatchObject({
      code: "CONFLICT",
      message: "Someone changed this appointment while you were editing it.",
    });
  });

  it("a change keeps the school extension", async () => {
    const home = await households.create();
    const school = { kind: "conference", parentAttendance: "required" } as const;
    const added = await add(home, dentist(home, { title: "Conference", extensions: { school } }));
    const path = `/v1/calendar/appointments/${added.id}`;
    const res = await send(home.parentId, "PUT", path, changeBody(dentist(home, { title: "Conference (gym)" }), 1));
    expect(res.status).toBe(200);
    const read = AppointmentResponseSchema.parse(await (await send(home.parentId, "GET", path)).json()).appointment;
    expect(read).toMatchObject({ title: "Conference (gym)", version: 2, extensions: { school } });
  });

  it("a skipped start time is a 400 on content.timing.start", async () => {
    const home = await households.create();
    const added = await add(home, dentist(home));
    const timing = { kind: "timed", start: "2027-03-14T02:30", end: null, timeZone: "America/Detroit" } as const;
    const res = await send(
      home.parentId,
      "PUT",
      `/v1/calendar/appointments/${added.id}`,
      changeBody(dentist(home, { timing }), 1),
    );
    expect(res.status).toBe(400);
    expect((await errorOf(res)).details).toEqual([
      { path: "content.timing.start", message: "The clock skips this time that day" },
    ]);
  });

  it("a removed person can't be added", async () => {
    const home = await households.create();
    await prisma.member.update({ where: { id: home.kidId }, data: { removedAt: new Date() } });
    const res = await send(home.parentId, "POST", "/v1/calendar/appointments", dentist(home));
    expect(res.status).toBe(400);
    expect(await errorOf(res)).toMatchObject({
      code: "VALIDATION_ERROR",
      details: [{ path: "memberIds", message: "Choose people who are in the household" }],
    });
  });

  it("a kid can't add", async () => {
    const home = await households.create();
    const res = await send(home.kidId, "POST", "/v1/calendar/appointments", dentist(home));
    expect(res.status).toBe(403);
  });

  it("a parent lists the people for the picker, and a kid can't", async () => {
    const home = await households.create();
    const res = await send(home.parentId, "GET", "/v1/calendar/people");
    expect(CalendarPeopleResponseSchema.parse(await res.json()).members.map((m) => m.displayName)).toEqual([
      "kid",
      "parent",
    ]);
    expect((await send(home.kidId, "GET", "/v1/calendar/people")).status).toBe(403);
  });

  it("an appointment from another household is a 404", async () => {
    const home = await households.create();
    const other = await households.create();
    const theirs = await add(other, dentist(other));
    const path = `/v1/calendar/appointments/${theirs.id}`;
    const read = await send(home.parentId, "GET", path);
    expect(read.status).toBe(404);
    expect((await errorOf(read)).message).toBe("There is no such appointment.");
    expect((await send(home.parentId, "PUT", path, changeBody(dentist(home), 1))).status).toBe(404);
    expect((await send(home.parentId, "GET", "/v1/calendar/appointments/not-a-uuid")).status).toBe(404);
  });

  it("a range over 62 days is a 400 on to", async () => {
    const home = await households.create();
    const res = await send(home.parentId, "GET", "/v1/calendar/appointments?from=2026-01-01&to=2026-03-04");
    expect(res.status).toBe(400);
    expect((await errorOf(res)).details).toEqual([{ path: "to", message: "Ask for 62 days or fewer" }]);
  });

  describe("which app saved it", () => {
    /** A household whose parent has allowed an app named Hearth, and a way to call as that app. */
    async function withHearth() {
      const home = await households.create();
      const clientId = `client-${randomUUID()}`;
      const hearth = await createApp(prisma, {
        householdId: home.id,
        name: "Hearth",
        clientId,
        redirectUrls: ["https://app.example/callback"],
        scopes: [...APP_SCOPES],
        createdById: home.parentId,
      });
      await allowApp(prisma, { appId: hearth.id, memberId: home.parentId, scopes: hearth.scopes });
      const asHearth = (method: string, path: string, body?: unknown) =>
        app.request(path, {
          method,
          headers: { "x-test-member": home.parentId, "x-test-app": clientId, "content-type": "application/json" },
          body: body === undefined ? undefined : JSON.stringify(body),
        });
      return { home, asHearth };
    }
    const savedByOf = async (res: Response) => AppointmentResponseSchema.parse(await res.json()).savedBy;

    it("says the person and the app for an appointment added through an app", async () => {
      const { home, asHearth } = await withHearth();
      const added = await asHearth("POST", "/v1/calendar/appointments", dentist(home));
      expect(added.status).toBe(201);
      const body = AppointmentResponseSchema.parse(await added.json());
      expect(body.savedBy).toEqual({ name: "parent", appName: "Hearth" });
      const id = body.appointment.id;
      expect(await savedByOf(await send(home.kidId, "GET", `/v1/calendar/appointments/${id}`))).toEqual({
        name: "parent",
        appName: "Hearth",
      });
    });

    it("says no app for a person's own change to an app's appointment", async () => {
      const { home, asHearth } = await withHearth();
      const added = AppointmentResponseSchema.parse(
        await (await asHearth("POST", "/v1/calendar/appointments", dentist(home))).json(),
      ).appointment;
      const path = `/v1/calendar/appointments/${added.id}`;
      const changed = await send(home.parentId, "PUT", path, changeBody(dentist(home, { title: "Orthodontist" }), 1));
      expect(changed.status).toBe(200);
      expect(await savedByOf(changed)).toEqual({ name: "parent", appName: null });
      expect(await savedByOf(await send(home.parentId, "GET", path))).toEqual({ name: "parent", appName: null });
    });

    it("says the app for a change made through it, and a person's added appointment has none", async () => {
      const { home, asHearth } = await withHearth();
      const mine = await add(home, dentist(home));
      const path = `/v1/calendar/appointments/${mine.id}`;
      expect(await savedByOf(await send(home.parentId, "GET", path))).toEqual({ name: "parent", appName: null });
      const changed = await asHearth("PUT", path, changeBody(dentist(home, { title: "Orthodontist" }), 1));
      expect(changed.status).toBe(200);
      expect(await savedByOf(changed)).toEqual({ name: "parent", appName: "Hearth" });
    });

    it("keeps an app's stale change a 409", async () => {
      const { home, asHearth } = await withHearth();
      const mine = await add(home, dentist(home));
      const path = `/v1/calendar/appointments/${mine.id}`;
      expect((await send(home.parentId, "PUT", path, changeBody(dentist(home, { title: "Moved" }), 1))).status).toBe(200);
      const stale = await asHearth("PUT", path, changeBody(dentist(home, { title: "Late" }), 1));
      expect(stale.status).toBe(409);
      expect((await errorOf(stale)).code).toBe("CONFLICT");
    });
  });
});
