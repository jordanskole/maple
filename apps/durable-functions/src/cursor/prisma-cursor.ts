import type { PrismaClient } from "@maple/prisma";
import type { TimerCursor } from "../timer-client.js";

/** A TimerCursor in the RunnerCursor table, one row per name. */
export function createPrismaTimerCursor(prisma: PrismaClient, name: string): TimerCursor {
  return {
    async read() {
      return (await prisma.runnerCursor.findUnique({ where: { name } }))?.position ?? null;
    },
    async write(position) {
      await prisma.runnerCursor.upsert({ where: { name }, create: { name, position }, update: { position } });
    },
  };
}
