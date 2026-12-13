import { randomUUID } from "node:crypto";
import type { LambdaContext, LambdaEvent } from "@hono/aws-lambda";
import { loadPrisma } from "@maple/identity/aws";
import { createMember, ensureStarterRoles, type PrismaClient } from "@maple/prisma";
import { MeSchema } from "@maple/schema";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { handler } from "./lambda.js";

describe.skipIf(!process.env.DATABASE_URL)("the Lambda handler (local Postgres)", () => {
  let prisma: PrismaClient;
  // Chosen here, not read back: Prisma takes an undefined id as "any", so a failed setup would have afterAll delete every row.
  const householdId = randomUUID();
  let kidId: string;

  beforeAll(async () => {
    vi.stubEnv("USER_POOL_ID", "us-east-2_example"); // never called: GET /v1/me does not use the user pool
    for (const name of ["SCHEDULE_GROUP", "STARTER_ARN", "SCHEDULER_ROLE_ARN"]) vi.stubEnv(name, "unused");
    prisma = await loadPrisma();
    await prisma.household.create({ data: { id: householdId, name: `Test household ${householdId}` } });
    await ensureStarterRoles(prisma, householdId);
    const kidRole = await prisma.role.findUniqueOrThrow({ where: { householdId_name: { householdId, name: "kid" } } });
    kidId = (await createMember(prisma, { householdId, displayName: "Kid A", roleIds: [kidRole.id] })).id;
  });

  afterAll(async () => {
    vi.unstubAllEnvs();
    const where = { householdId };
    await prisma.memberRole.deleteMany({ where: { member: where } });
    await prisma.member.deleteMany({ where });
    await prisma.principal.deleteMany({ where });
    await prisma.role.deleteMany({ where });
    await prisma.household.deleteMany({ where: { id: householdId } });
    await prisma.$disconnect();
  });

  it("serves the member in the verified claims", async () => {
    const event = {
      version: "2.0",
      routeKey: "GET /v1/{proxy+}",
      rawPath: "/v1/me",
      rawQueryString: "",
      headers: { host: "api.example" },
      requestContext: {
        domainName: "api.example",
        http: { method: "GET", path: "/v1/me", protocol: "HTTP/1.1", sourceIp: "192.0.2.1", userAgent: "test" },
        authorizer: { jwt: { claims: { "maple:memberId": kidId }, scopes: null } },
      },
      body: null,
      isBase64Encoded: false,
    };
    const result = await handler(event as unknown as LambdaEvent, {} as LambdaContext);
    expect(result.statusCode).toBe(200);
    expect(MeSchema.parse(JSON.parse(result.body))).toMatchObject({ memberId: kidId, householdId, displayName: "Kid A" });
  });
});
