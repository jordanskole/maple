import { expect, it } from "vitest";
import type { InstanceStore } from "./store.js";

/** The behaviour every InstanceStore must have; run against each implementation. */
export function instanceStoreContract(
  makeStore: () => Promise<{ store: InstanceStore; definitionId: string; versionId: string; nextVersionId: string; householdId: string }>,
): void {
  it("keys an instance by automation and event, and only the run that created it owns it", async () => {
    const { store, definitionId, versionId, householdId } = await makeStore();
    const key = { definitionId, versionId, householdId, triggerEventId: "evt-5", executionName: "reactor-o", runId: "run-a" };
    const first = await store.loadOrCreate(key);
    expect(first.owner).toBe(true);
    expect((await store.loadOrCreate(key)).owner).toBe(true);
    const other = await store.loadOrCreate({ ...key, runId: "run-b" });
    expect(other).toMatchObject({ id: first.id, owner: false });
  });

  it("gives a new version of the automation the existing instance, so an edit does not re-run an event", async () => {
    const { store, definitionId, versionId, nextVersionId, householdId } = await makeStore();
    const key = { definitionId, versionId, householdId, triggerEventId: "evt-7", executionName: "reactor-v", runId: "run-v1" };
    const first = await store.loadOrCreate(key);
    const again = await store.loadOrCreate({ ...key, versionId: nextVersionId, runId: "run-v2" });
    expect(again).toMatchObject({ id: first.id, owner: false });
  });

  it("records an error apart from the snapshot", async () => {
    const { store, definitionId, versionId, householdId } = await makeStore();
    const { id } = await store.loadOrCreate({ definitionId, versionId, householdId, triggerEventId: "evt-6", executionName: "reactor-e", runId: "run-e" });
    await store.save(id, null, "failed", "it broke");
    expect(await store.get(id)).toEqual({ status: "failed", snapshot: null, error: "it broke" });
  });

  it("returns the same instance for the same version and event", async () => {
    const { store, definitionId, versionId, householdId } = await makeStore();
    const key = { definitionId, versionId, householdId, triggerEventId: "evt-1", executionName: "reactor-x", runId: "run-1" };
    const first = await store.loadOrCreate(key);
    const second = await store.loadOrCreate(key);
    expect(second.id).toBe(first.id);
    expect(first.snapshot).toBeNull();
    expect(first.status).toBe("running");
  });

  it("returns what was saved", async () => {
    const { store, definitionId, versionId, householdId } = await makeStore();
    const { id } = await store.loadOrCreate({ definitionId, versionId, householdId, triggerEventId: "evt-2", executionName: "reactor-y", runId: "run-evt-2" });
    await store.save(id, { value: "action_0" }, "running");
    expect(await store.get(id)).toEqual({ status: "running", snapshot: { value: "action_0" }, error: null });
    expect(await store.get("019b0000-0000-7000-8000-0000000000ff")).toBeNull();
  });

  it("lists instances by status", async () => {
    const { store, definitionId, versionId, householdId } = await makeStore();
    const a = await store.loadOrCreate({ definitionId, versionId, householdId, triggerEventId: "evt-3", executionName: "reactor-a", runId: "run-evt-3" });
    const b = await store.loadOrCreate({ definitionId, versionId, householdId, triggerEventId: "evt-4", executionName: "reactor-b", runId: "run-evt-4" });
    await store.save(b.id, { value: "done" }, "done");
    const running = await store.list("running");
    expect(running.map((row) => row.id)).toContain(a.id);
    expect(running.map((row) => row.id)).not.toContain(b.id);
    expect(running.find((row) => row.id === a.id)?.executionName).toBe("reactor-a");
  });
}
