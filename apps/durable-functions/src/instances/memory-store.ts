import { randomUUID } from "node:crypto";
import type { AutomationInstanceStatus } from "@maple/schema";
import type { InstanceRow, InstanceStore } from "./store.js";

type Row = InstanceRow & { key: string; snapshot: unknown | null };

/** An InstanceStore in a Map, for tests and the in-memory adapter. */
export function createMemoryInstanceStore(): InstanceStore & { size(): number } {
  const rows = new Map<string, Row>();
  const byKey = new Map<string, string>();

  return {
    async loadOrCreate({ versionId, triggerEventId, executionName }) {
      const key = `${versionId}:${triggerEventId}`;
      const existingId = byKey.get(key);
      const existing = existingId ? rows.get(existingId) : undefined;
      if (existing) return { id: existing.id, snapshot: existing.snapshot, status: existing.status };
      const row: Row = { id: randomUUID(), key, executionName, status: "running", snapshot: null, createdAt: new Date() };
      rows.set(row.id, row);
      byKey.set(key, row.id);
      return { id: row.id, snapshot: null, status: "running" };
    },
    async save(id: string, snapshot: unknown, status: AutomationInstanceStatus) {
      const row = rows.get(id);
      if (!row) throw new Error(`No automation instance ${id}`);
      row.snapshot = snapshot;
      row.status = status;
    },
    async get(id) {
      const row = rows.get(id);
      return row ? { status: row.status, snapshot: row.snapshot } : null;
    },
    async list(status) {
      return [...rows.values()]
        .filter((row) => !status || row.status === status)
        .map(({ id, executionName, status: rowStatus, createdAt }) => ({ id, executionName, status: rowStatus, createdAt }));
    },
    size: () => rows.size,
  };
}
