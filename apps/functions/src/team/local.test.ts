import { allowApp, createApp, createPrismaClient } from "@maple/prisma";
import { APP_SCOPES, MeSchema } from "@maple/schema";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { testHouseholds } from "../automations/test-household.js";
import { assertLoopback } from "./loopback.js";

// `local.ts` listens when it is imported. Here it only hands over the app it would have served.
const served = vi.hoisted(() => ({ fetch: undefined as ((request: Request) => Response | Promise<Response>) | undefined }));
vi.mock("@hono/node-server", () => ({ serve: (options: { fetch: typeof served.fetch }) => void (served.fetch = options.fetch) }));

const hasDatabase = Boolean(process.env.DATABASE_URL);

describe("assertLoopback", () => {
  it("refuses to listen on a host that is not loopback", () => {
    expect(() => assertLoopback("0.0.0.0")).toThrow(/loopback/);
    expect(() => assertLoopback("192.168.1.5")).toThrow(/loopback/);
    expect(() => assertLoopback("example.com")).toThrow(/loopback/);
    expect(() => assertLoopback("127.example.com")).toThrow(/loopback/);
  });

  it("accepts loopback hosts", () => {
    for (const host of ["127.0.0.1", "localhost", "::1"]) expect(() => assertLoopback(host)).not.toThrow();
  });
});

describe("the local API's dev headers", () => {
  beforeAll(async () => {
    // Without a database nothing is connected to: the first test is refused before any query.
    if (!process.env.DATABASE_URL) vi.stubEnv("DATABASE_URL", "postgresql://nobody@127.0.0.1:1/none");
    await import("./local.js");
  });
  afterAll(() => void vi.unstubAllEnvs());

  const me = async (headers: Record<string, string>) => served.fetch!(new Request("http://localhost/v1/me", { headers }));

  it("answers 401 to x-maple-dev-app alone", async () => {
    expect((await me({ "x-maple-dev-app": "some-client" })).status).toBe(401);
  });

  it.skipIf(!hasDatabase)("takes a person, and an app only with a real grant", async () => {
    const prisma = createPrismaClient();
    const households = testHouseholds(prisma);
    try {
      const home = await households.create();
      const clientId = `client-${home.id}`;
      const headers = { "x-maple-dev-member": home.parentId, "x-maple-dev-app": clientId };
      expect((await me({ "x-maple-dev-member": home.parentId })).status).toBe(200);
      expect((await me(headers)).status).toBe(401);

      const app = await createApp(prisma, { householdId: home.id, name: "x", clientId, redirectUrls: [], scopes: [...APP_SCOPES], createdById: home.parentId });
      expect((await me(headers)).status).toBe(401);
      await allowApp(prisma, { appId: app.id, memberId: home.parentId, scopes: app.scopes });
      const res = await me(headers);
      expect(res.status).toBe(200);
      expect(MeSchema.parse(await res.json()).permissions).toEqual([...APP_SCOPES]);
    } finally {
      await households.cleanUp();
      await prisma.$disconnect();
    }
  });
});
