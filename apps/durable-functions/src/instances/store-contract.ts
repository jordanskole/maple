import { expect, it } from "vitest";
import type { InstanceStore } from "./store.js";

/** The behaviour every InstanceStore must have; run against each implementation. */
export function instanceStoreContract(
  makeStore: () => Promise<{ store: InstanceStore; versionId: string; householdId: string }>,
): void {
  it("returns the same instance for the same version and event", async () => {
    const { store, versionId, householdId } = await makeStore();
    const key = { versionId, householdId, triggerEventId: "evt-1", executionName: "reactor-x" };
    const first = await store.loadOrCreate(key);
    const second = await store.loadOrCreate(key);
    expect(second.id).toBe(first.id);
    expect(first.snapshot).toBeNull();
    expect(first.status).toBe("running");
  });

  it("returns what was saved", async () => {
    const { store, versionId, householdId } = await makeStore();
    const { id } = await store.loadOrCreate({ versionId, householdId, triggerEventId: "evt-2", executionName: "reactor-y" });
    await store.save(id, { value: "action_0" }, "running");
    expect(await store.get(id)).toEqual({ status: "running", snapshot: { value: "action_0" } });
    expect(await store.get("019b0000-0000-7000-8000-0000000000ff")).toBeNull();
  });

  it("lists instances by status", async () => {
    const { store, versionId, householdId } = await makeStore();
    const a = await store.loadOrCreate({ versionId, householdId, triggerEventId: "evt-3", executionName: "reactor-a" });
    const b = await store.loadOrCreate({ versionId, householdId, triggerEventId: "evt-4", executionName: "reactor-b" });
    await store.save(b.id, { value: "done" }, "done");
    const running = await store.list("running");
    expect(running.map((row) => row.id)).toContain(a.id);
    expect(running.map((row) => row.id)).not.toContain(b.id);
    expect(running.find((row) => row.id === a.id)?.executionName).toBe("reactor-a");
  });
}
