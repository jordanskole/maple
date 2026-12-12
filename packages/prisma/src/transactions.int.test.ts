import { afterAll, describe, expect, it } from "vitest";
import { createPrismaClient } from "./index.js";
import { serializable } from "./transactions.js";

describe.skipIf(!process.env.DATABASE_URL)("serializable (local Postgres)", () => {
  const prisma = createPrismaClient();
  const ids: string[] = [];

  afterAll(async () => {
    await prisma.household.deleteMany({ where: { id: { in: ids } } });
    await prisma.$disconnect();
  });

  it("retries a conflict that Postgres reports only at commit", async () => {
    for (const name of ["on", "on"]) ids.push((await prisma.household.create({ data: { name } })).id);

    // Each turns off the other row if both are on. They write different rows, so nothing conflicts until commit.
    let attempts = 0;
    let release!: () => void;
    const bothHaveRead = new Promise<void>((resolve) => (release = resolve));
    const turnOff = (id: string) =>
      serializable(prisma, async (tx) => {
        const on = await tx.household.count({ where: { id: { in: ids }, name: "on" } });
        attempts += 1;
        if (attempts === 2) release();
        await bothHaveRead;
        if (on < 2) return false;
        await tx.household.update({ where: { id }, data: { name: "off" } });
        return true;
      });

    const results = await Promise.all(ids.map(turnOff));
    expect(results.sort()).toEqual([false, true]);
    expect(attempts).toBe(3);
    expect(await prisma.household.count({ where: { id: { in: ids }, name: "on" } })).toBe(1);
  });
});
