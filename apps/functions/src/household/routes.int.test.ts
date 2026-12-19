import { createPrismaClient } from "@maple/prisma";
import { ApiErrorBodySchema, HouseholdResponseSchema } from "@maple/schema";
import { afterAll, describe, expect, it } from "vitest";
import { testHouseholds } from "../automations/test-household.js";
import { createApi } from "../shared/api.js";
import { testIdentityOf } from "../shared/test-identity.js";
import { HOUSEHOLD_ROUTES } from "./routes.js";

describe.skipIf(!process.env.DATABASE_URL)("the household API (local Postgres)", () => {
  const prisma = createPrismaClient();
  const households = testHouseholds(prisma);
  const app = createApi(HOUSEHOLD_ROUTES, {
    prisma,
    identityOf: testIdentityOf,
  });

  const send = (memberId: string, method: string, body?: unknown) =>
    app.request("/v1/household", {
      method,
      headers: {
        "x-test-member": memberId,
        "content-type": "application/json",
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  const errorOf = async (res: Response) => ApiErrorBodySchema.parse(await res.json()).error;

  afterAll(async () => {
    await households.cleanUp();
    await prisma.$disconnect();
  });

  it("a kid reads the household", async () => {
    const home = await households.create();
    const res = await send(home.kidId, "GET");
    expect(res.status).toBe(200);
    expect(HouseholdResponseSchema.parse(await res.json())).toMatchObject({
      id: home.id,
      timeZone: "America/Detroit",
    });
  });

  it("a household with no zone reads as null", async () => {
    const home = await households.create({ timeZone: null });
    expect(HouseholdResponseSchema.parse(await (await send(home.kidId, "GET")).json()).timeZone).toBeNull();
  });

  it("a parent sets the zone", async () => {
    const home = await households.create({ timeZone: null });
    const res = await send(home.parentId, "PATCH", {
      timeZone: "America/Chicago",
    });
    expect(res.status).toBe(200);
    expect(HouseholdResponseSchema.parse(await res.json())).toMatchObject({
      id: home.id,
      timeZone: "America/Chicago",
    });
  });

  it("a kid may not set the zone", async () => {
    const home = await households.create();
    const res = await send(home.kidId, "PATCH", {
      timeZone: "America/Chicago",
    });
    expect(res.status).toBe(403);
    expect((await errorOf(res)).code).toBe("FORBIDDEN");
  });

  it("an unknown zone is a 400 on timeZone", async () => {
    const home = await households.create();
    const res = await send(home.parentId, "PATCH", {
      timeZone: "Mars/Olympus",
    });
    expect(res.status).toBe(400);
    expect((await errorOf(res)).details).toEqual([{ path: "timeZone", message: "Choose a time zone" }]);
  });
});
