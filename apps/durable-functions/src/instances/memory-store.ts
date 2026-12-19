import { randomUUID } from "node:crypto";
import type { AutomationInstanceStatus } from "@maple/schema";
import type { InstanceRow, InstanceStore } from "./store.js";

type Row = InstanceRow & { key: string; snapshot: unknown | null; error: string | null; runId: string };

/** An InstanceStore in a Map, for tests and the in-memory adapter. */
export function createMemoryInstanceStore({ enabled = () => true }: { enabled?: () => boolean } = {}): InstanceStore & { size(): number } {
  const rows = new Map<string, Row>();
  const byKey = new Map<string, string>();

  return {
    async loadOrCreate({ definitionId, triggerEventId, executionName, runId }) {
      const key = `${definitionId}:${triggerEventId}`;
      const existingId = byKey.get(key);
      const existing = existingId ? rows.get(existingId) : undefined;
      if (existing) {
        return { id: existing.id, snapshot: existing.snapshot, status: existing.status, owner: existing.runId === runId };
      }
      const row: Row = {
        id: randomUUID(),
        key,
        executionName,
        runId,
        status: "running",
        snapshot: null,
        error: null,
        createdAt: new Date(),
      };
      rows.set(row.id, row);
      byKey.set(key, row.id);
      return { id: row.id, snapshot: null, status: "running", owner: true };
    },
    async save(id: string, snapshot: unknown | null, status: AutomationInstanceStatus, error: string | null = null) {
      const row = rows.get(id);
      if (!row) throw new Error(`No automation instance ${id}`);
      row.snapshot = snapshot;
      row.status = status;
      row.error = error;
    },
    async get(id) {
      const row = rows.get(id);
      return row ? { status: row.status, snapshot: row.snapshot, error: row.error } : null;
    },
    async list(status) {
      return [...rows.values()]
        .filter((row) => !status || row.status === status)
        .map(({ id, executionName, status: rowStatus, createdAt }) => ({ id, executionName, status: rowStatus, createdAt }));
    },
    isEnabled: async () => enabled(),
    size: () => rows.size,
  };
}
