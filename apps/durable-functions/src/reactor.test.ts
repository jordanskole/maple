import { describe, expect, it } from "vitest";
import { reactorInputFor, NOTES } from "../test/fixtures.js";
import { InMemoryRunner } from "./adapters/in-memory/run-context.js";
import { createMemoryInstanceStore } from "./instances/memory-store.js";
import { runReactor } from "./reactor.js";
import { registriesWith } from "../test/counting-actions.js";
import { runnerLibraries, TEST_REGISTRIES } from "./test-entries.js";

describe("runReactor", () => {
  it("retries an action that throws once, then finishes, advancing the machine once", async () => {
    let calls = 0;
    const registries = registriesWith({
      logNote: async () => {
        calls += 1;
        if (calls === 1) throw new Error("flaky");
        return { logged: true };
      },
    });
    const runner = new InMemoryRunner();
    const instances = createMemoryInstanceStore();
    const input = reactorInputFor({ ...NOTES, config: { ...NOTES.config, actions: [NOTES.config.actions[0]!] } });
    const run = await runner.run("r1", (ctx) => runReactor(ctx, input, { instances, executionName: "r1", registries }));
    expect(run.status).toBe("SUCCEEDED");
    expect(calls).toBe(2);
    expect(run.ops.filter((op) => op === "run-machine-0")).toHaveLength(1);
  });

  it("gives each action an idempotency key that stays the same when the step is retried", async () => {
    const keys: string[] = [];
    const registries = registriesWith({
      logNote: async (_params, ctx) => {
        keys.push(ctx.idempotencyKey);
        if (keys.length === 1) throw new Error("flaky");
        return { logged: true };
      },
    });
    const runner = new InMemoryRunner();
    const input = reactorInputFor(NOTES);
    await runner.run("r-key", (ctx) => runReactor(ctx, input, { instances: createMemoryInstanceStore(), executionName: "reactor-abc", registries }));
    expect(keys).toEqual(["reactor-abc:action-0-logNote", "reactor-abc:action-0-logNote", "reactor-abc:action-1-logNote"]);
  });

  it("fails the run, without running anything, when the config no longer validates", async () => {
    let calls = 0;
    const registries = registriesWith({ logNote: async () => ({ logged: (calls += 1) > 0 }) });
    const runner = new InMemoryRunner();
    const instances = createMemoryInstanceStore();
    const input = reactorInputFor({ ...NOTES, config: { ...NOTES.config, actions: [{ order: 0, action: { type: "nope" } }] } });
    const run = await runner.run("r2", (ctx) => runReactor(ctx, input, { instances, executionName: "r2", registries }));
    expect(run.status).toBe("FAILED");
    expect(run.error).toContain('Invalid automation config: Unknown action type "nope"');
    expect(calls).toBe(0);
    const [row] = await instances.list();
    expect(row?.status).toBe("failed");
    // The error has its own field; the snapshot column only ever holds an XState snapshot.
    expect(await instances.get(row!.id)).toMatchObject({ snapshot: null, error: expect.stringContaining('Unknown action type "nope"') });
  });

  it("rejects the test-only actions when the test entries are off", async () => {
    const runner = new InMemoryRunner();
    const instances = createMemoryInstanceStore();
    const run = await runner.run("r-prod", (ctx) =>
      runReactor(ctx, reactorInputFor(NOTES), {
        instances,
        executionName: "r-prod",
        registries: runnerLibraries({ testEntries: false }),
      }),
    );
    expect(run.status).toBe("FAILED");
    expect(run.error).toContain('Unknown action type "logNote"');
  });

  it("records an action's failure in the error field", async () => {
    const runner = new InMemoryRunner();
    const instances = createMemoryInstanceStore();
    const input = reactorInputFor({ ...NOTES, config: { ...NOTES.config, actions: [{ order: 0, action: { type: "failAlways", message: "boom" } }] } });
    await runner.run("r3", (ctx) => runReactor(ctx, input, { instances, executionName: "r3", registries: TEST_REGISTRIES }));
    const [row] = await instances.list();
    expect(await instances.get(row!.id)).toMatchObject({ status: "failed", error: "boom" });
  });

  it("fails an action whose result is not the shape it promised", async () => {
    const instances = createMemoryInstanceStore();
    const registries = registriesWith({ logNote: async () => ({ logged: "yes" }) });
    const run = await new InMemoryRunner().run("r-shape", (ctx) => runReactor(ctx, reactorInputFor(NOTES), { instances, executionName: "r-shape", registries }));
    expect(run.status).toBe("FAILED");
    expect(run.error).toContain('Action "logNote" returned an unexpected result');
  });

  describe("a second run for the same automation and event", () => {
    function counting() {
      let calls = 0;
      const registries = registriesWith({ logNote: async () => ({ logged: (calls += 1) > 0 }) });
      return { registries, calls: () => calls };
    }

    it("does nothing once the first run has finished", async () => {
      const instances = createMemoryInstanceStore();
      const { registries, calls } = counting();
      const input = reactorInputFor(NOTES);
      const run = (runner: InMemoryRunner) =>
        runner.run("same-name", (ctx) => runReactor(ctx, input, { instances, executionName: "same-name", registries }));
      await run(new InMemoryRunner());
      const second = await run(new InMemoryRunner());
      expect(second.status).toBe("SUCCEEDED");
      expect(second.result).toMatchObject({ status: "done", duplicate: true });
      expect(calls()).toBe(2);
      expect(instances.size()).toBe(1);
    });

    it("does not repeat the action the first run is part-way through", async () => {
      const instances = createMemoryInstanceStore();
      const { registries, calls } = counting();
      const input = reactorInputFor(NOTES);
      const go = (runner: InMemoryRunner, opts = {}) =>
        runner.run("same-name", (ctx) => runReactor(ctx, input, { instances, executionName: "same-name", registries }), opts);
      // The first run stops after saving its trigger snapshot (it sits in action_0).
      const first = new InMemoryRunner();
      await go(first, { interruptAfterOps: 4 });
      const second = await go(new InMemoryRunner());
      expect(second.result).toMatchObject({ duplicate: true });
      expect(calls()).toBe(0);
      await first.resume("same-name");
      expect(calls()).toBe(2);
    });
  });
});
