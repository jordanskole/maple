import { createPrismaClient } from "@maple/prisma";
import { afterAll, describe, expect, it } from "vitest";
import { createPrismaTimerCursor } from "./prisma-cursor.js";

describe.skipIf(!process.env.DATABASE_URL)("Prisma timer cursor (local Postgres)", () => {
  const prisma = createPrismaClient();
  const name = `test-${Date.now()}`;

  afterAll(async () => {
    await prisma.runnerCursor.deleteMany({ where: { name } });
    await prisma.$disconnect();
  });

  it("reads null until written, then the last position written", async () => {
    const cursor = createPrismaTimerCursor(prisma, name);
    expect(await cursor.read()).toBeNull();
    await cursor.write(new Date("2026-12-08T10:00:00Z"));
    await cursor.write(new Date("2026-12-08T10:10:00Z"));
    expect(await cursor.read()).toEqual(new Date("2026-12-08T10:10:00Z"));
  });
});
