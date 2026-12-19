import { afterAll, describe, expect, it } from "vitest";
import { createPrismaClient, type PrismaClient } from "./index.js";
import { serializable } from "./transactions.js";

/** A client whose every commit takes this much longer, like a busy server's. */
function slowToCommit(ms: number): PrismaClient {
  const url = new URL(process.env.DATABASE_URL ?? "");
  url.searchParams.set("options", `-c commit_delay=${ms * 1000} -c commit_siblings=0`);
  return createPrismaClient(url.href);
}

describe.skipIf(!process.env.DATABASE_URL)("serializable (local Postgres)", () => {
  const prisma = createPrismaClient();
  const ids: string[] = [];

  afterAll(async () => {
    await prisma.household.deleteMany({ where: { id: { in: ids } } });
    await prisma.$disconnect();
  });

  /** Two transactions that each turn off the other's row if both are on: they conflict, but only at commit. */
  async function conflict(client: PrismaClient) {
    const pair: string[] = [];
    for (const name of ["on", "on"]) pair.push((await prisma.household.create({ data: { name } })).id);
    ids.push(...pair);

    let attempts = 0;
    let release!: () => void;
    const bothHaveRead = new Promise<void>((resolve) => (release = resolve));
    const turnOff = (id: string) =>
      serializable(client, async (tx) => {
        const on = await tx.household.count({ where: { id: { in: pair }, name: "on" } });
        attempts += 1;
        if (attempts === 2) release();
        await bothHaveRead;
        if (on < 2) return false;
        await tx.household.update({ where: { id }, data: { name: "off" } });
        return true;
      });

    const results = await Promise.all(pair.map(turnOff));
    const stillOn = await prisma.household.count({ where: { id: { in: pair }, name: "on" } });
    return { results: results.sort(), attempts, stillOn };
  }

  it("retries a conflict that Postgres reports only at commit", async () => {
    const { results, attempts, stillOn } = await conflict(prisma);
    expect(results).toEqual([false, true]);
    // Two first tries and at least one retry: a retry can meet the same conflict while the winner is still committing.
    expect(attempts).toBeGreaterThanOrEqual(3);
    expect(stillOn).toBe(1);
  });

  it("outlasts a winner that is slow to commit", async () => {
    const slow = slowToCommit(40);
    try {
      expect(await slow.$queryRaw`SHOW commit_delay`).toEqual([{ commit_delay: "40000" }]);
      const { results, stillOn } = await conflict(slow);
      expect(results).toEqual([false, true]);
      expect(stillOn).toBe(1);
    } finally {
      await slow.$disconnect();
    }
  });
});
