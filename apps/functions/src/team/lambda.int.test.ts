import { randomUUID } from "node:crypto";
import type { LambdaContext, LambdaEvent } from "@hono/aws-lambda";
import { loadPrisma } from "@maple/identity/aws";
import { allowApp, createApp, createMember, ensureStarterRoles, type PrismaClient } from "@maple/prisma";
import { APP_SCOPES, MeSchema } from "@maple/schema";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { appToken, TEST_POOL, webToken } from "../shared/test-tokens.js";
import { handler } from "./lambda.js";

// The real verifier, reading the tests' keys instead of fetching Cognito's.
vi.mock("@maple/identity/aws", async (importOriginal) => {
  const original = await importOriginal<typeof import("@maple/identity/aws")>();
  const { testKeys } = await import("../shared/test-tokens.js");
  const cognitoTokenVerifier: typeof original.cognitoTokenVerifier = (options) =>
    original.cognitoTokenVerifier({ ...options, fetchKeys: testKeys });
  return { ...original, cognitoTokenVerifier };
});

describe.skipIf(!process.env.DATABASE_URL)("the Lambda handler (local Postgres)", () => {
  let prisma: PrismaClient;
  // Chosen here, not read back: Prisma takes an undefined id as "any", so a failed setup would have afterAll delete every row.
  const householdId = randomUUID();
  const clientId = `app-${householdId}`;
  let kidId: string;
  let parentId: string;

  beforeAll(async () => {
    vi.stubEnv("USER_POOL_ID", TEST_POOL.userPoolId); // never called: GET /v1/me does not use the user pool
    vi.stubEnv("WEB_CLIENT_ID", TEST_POOL.webClientId);
    for (const name of ["SCHEDULE_GROUP", "STARTER_ARN", "SCHEDULER_ROLE_ARN"]) vi.stubEnv(name, "unused");
    vi.stubEnv("WEB_URLS", "http://localhost:3000/");
    prisma = await loadPrisma();
    await prisma.household.create({ data: { id: householdId, name: `Test household ${householdId}` } });
    await ensureStarterRoles(prisma, householdId);
    const add = async (name: string, displayName: string) => {
      const role = await prisma.role.findUniqueOrThrow({ where: { householdId_name: { householdId, name } } });
      return (await createMember(prisma, { householdId, displayName, roleIds: [role.id] })).id;
    };
    kidId = await add("kid", "Kid A");
    parentId = await add("parent", "Parent A");
    const app = await createApp(prisma, { householdId, name: "Test app", clientId, redirectUrls: [], scopes: [...APP_SCOPES], createdById: parentId });
    await allowApp(prisma, { appId: app.id, memberId: parentId, scopes: app.scopes });
  });

  afterAll(async () => {
    vi.unstubAllEnvs();
    const where = { householdId };
    await prisma.appGrant.deleteMany({ where: { app: where } });
    await prisma.app.deleteMany({ where });
    await prisma.memberRole.deleteMany({ where: { member: where } });
    await prisma.member.deleteMany({ where });
    await prisma.principal.deleteMany({ where });
    await prisma.role.deleteMany({ where });
    await prisma.household.deleteMany({ where: { id: householdId } });
    await prisma.$disconnect();
  });

  /** `GET /v1/me` with this token. The event's gateway claims, which the API never reads, always name the parent. */
  async function me(authorization: string) {
    const event = {
      version: "2.0",
      routeKey: "GET /v1/{proxy+}",
      rawPath: "/v1/me",
      rawQueryString: "",
      headers: { host: "api.example", authorization },
      requestContext: {
        domainName: "api.example",
        http: { method: "GET", path: "/v1/me", protocol: "HTTP/1.1", sourceIp: "192.0.2.1", userAgent: "test" },
        authorizer: { jwt: { claims: { "maple:memberId": parentId }, scopes: null } },
      },
      body: null,
      isBase64Encoded: false,
    };
    return handler(event as unknown as LambdaEvent, {} as LambdaContext);
  }

  it("serves the person in the token, not the one in the gateway's claims", async () => {
    const result = await me(webToken(kidId));
    expect(result.statusCode).toBe(200);
    expect(MeSchema.parse(JSON.parse(result.body))).toMatchObject({ memberId: kidId, householdId, displayName: "Kid A" });
  });

  it("serves an app's token as the person who allowed it, with only its scopes", async () => {
    const result = await me(appToken(parentId, clientId));
    expect(result.statusCode).toBe(200);
    expect(MeSchema.parse(JSON.parse(result.body))).toMatchObject({ memberId: parentId, permissions: [...APP_SCOPES] });
  });

  it("answers 401 for an app the person has not allowed, and for a token with another signature", async () => {
    expect((await me(appToken(kidId, clientId))).statusCode).toBe(401);
    expect((await me(appToken(parentId, "some-other-client"))).statusCode).toBe(401);
    const [header, , signature] = webToken(kidId).split(".");
    const forged = [header, webToken(parentId).split(".")[1], signature].join(".");
    expect((await me(forged)).statusCode).toBe(401);
  });
});
