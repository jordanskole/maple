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
    async loadOrCreate({ definitionId, versionId, householdId, triggerEventId, executionName, runId }) {
      // The unique key on (definitionId, triggerEventId) makes the first run to insert
      // the row its owner; every later run reads the row back with someone else's runId.
      const row = await prisma.automationInstance.upsert({
        where: { definitionId_triggerEventId: { definitionId, triggerEventId } },
        create: { definitionId, versionId, householdId, triggerEventId, executionName, runId, snapshot: EMPTY_SNAPSHOT, status: "running" },
        update: {},
      });
      return {
        id: row.id,
        snapshot: isEmpty(row.snapshot) ? null : row.snapshot,
        status: AutomationInstanceStatusSchema.parse(row.status),
        owner: row.runId === runId,
      };
    },
    async save(id, snapshot, status, error = null) {
      await prisma.automationInstance.update({
        where: { id },
        data: { snapshot: (snapshot ?? EMPTY_SNAPSHOT) as Prisma.InputJsonValue, status, error },
      });
    },
    async get(id) {
      const row = await prisma.automationInstance.findUnique({ where: { id } });
      return row
        ? {
            status: AutomationInstanceStatusSchema.parse(row.status),
            snapshot: isEmpty(row.snapshot) ? null : row.snapshot,
            error: row.error,
          }
        : null;
    },
    async list(status) {
      const rows = await prisma.automationInstance.findMany({
        where: status ? { status } : {},
        orderBy: { createdAt: "asc" },
        select: { id: true, executionName: true, status: true, createdAt: true },
      });
      return rows.map((row) => ({ ...row, status: AutomationInstanceStatusSchema.parse(row.status) }));
    },
    async isEnabled(id) {
      const { definition } = await prisma.automationInstance.findUniqueOrThrow({ where: { id }, select: { definition: { select: { enabled: true } } } });
      return definition.enabled;
    },
  };
}
