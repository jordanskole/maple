import type { Prisma, PrismaClient } from "@maple/prisma";
import { AutomationInstanceStatusSchema } from "@maple/schema";
import type { InstanceStore } from "./store.js";

/** Stored for an instance that has not run its machine yet; read back as `null`. */
const EMPTY_SNAPSHOT = {};

function isEmpty(snapshot: unknown): boolean {
  return typeof snapshot === "object" && snapshot !== null && Object.keys(snapshot).length === 0;
}

/** The AutomationInstance table, through Prisma. */
export function createPrismaInstanceStore(prisma: PrismaClient): InstanceStore {
  return {
    async loadOrCreate({ versionId, householdId, triggerEventId, executionName }) {
      const row = await prisma.automationInstance.upsert({
        where: { versionId_triggerEventId: { versionId, triggerEventId } },
        create: { versionId, householdId, triggerEventId, executionName, snapshot: EMPTY_SNAPSHOT, status: "running" },
        update: {},
      });
      return {
        id: row.id,
        snapshot: isEmpty(row.snapshot) ? null : row.snapshot,
        status: AutomationInstanceStatusSchema.parse(row.status),
      };
    },
    async save(id, snapshot, status) {
      await prisma.automationInstance.update({
        where: { id },
        data: { snapshot: snapshot as Prisma.InputJsonValue, status },
      });
    },
    async get(id) {
      const row = await prisma.automationInstance.findUnique({ where: { id } });
      return row ? { status: AutomationInstanceStatusSchema.parse(row.status), snapshot: row.snapshot } : null;
    },
    async list(status) {
      const rows = await prisma.automationInstance.findMany({
        where: status ? { status } : {},
        orderBy: { createdAt: "asc" },
        select: { id: true, executionName: true, status: true, createdAt: true },
      });
      return rows.map((row) => ({ ...row, status: AutomationInstanceStatusSchema.parse(row.status) }));
    },
  };
}
