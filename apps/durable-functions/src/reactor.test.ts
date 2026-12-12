import { ACTION_FINISHED, RUN_FINISHED, RUN_STARTED } from "@maple/schema";
import { describe, expect, it } from "vitest";
import { reactorInputFor, NOTES, WAIT_1H } from "../test/fixtures.js";
import { InMemoryRunner } from "./adapters/in-memory/run-context.js";
import { createMemoryInstanceStore } from "./instances/memory-store.js";
import { runReactor } from "./reactor.js";
import { createMemoryRecorder } from "./records/memory-recorder.js";
import type { RunRecorder } from "./records/recorder.js";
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
    const run = await runner.run("r1", (ctx) => runReactor(ctx, input, { instances, recorder: createMemoryRecorder(), executionName: "r1", registries }));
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
    await runner.run("r-key", (ctx) => runReactor(ctx, input, { instances: createMemoryInstanceStore(), recorder: createMemoryRecorder(), executionName: "reactor-abc", registries }));
    expect(keys).toEqual(["reactor-abc:action-0-logNote", "reactor-abc:action-0-logNote", "reactor-abc:action-1-logNote"]);
  });

  it("fails the run, without running anything, when the config no longer validates", async () => {
    let calls = 0;
    const registries = registriesWith({ logNote: async () => ({ logged: (calls += 1) > 0 }) });
    const runner = new InMemoryRunner();
    const instances = createMemoryInstanceStore();
    const input = reactorInputFor({ ...NOTES, config: { ...NOTES.config, actions: [{ order: 0, action: { type: "nope" } }] } });
    const run = await runner.run("r2", (ctx) => runReactor(ctx, input, { instances, recorder: createMemoryRecorder(), executionName: "r2", registries }));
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
        recorder: createMemoryRecorder(),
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
    await runner.run("r3", (ctx) => runReactor(ctx, input, { instances, recorder: createMemoryRecorder(), executionName: "r3", registries: TEST_REGISTRIES }));
    const [row] = await instances.list();
    expect(await instances.get(row!.id)).toMatchObject({ status: "failed", error: "boom" });
  });

  it("fails an action whose result is not the shape it promised", async () => {
    const instances = createMemoryInstanceStore();
    const registries = registriesWith({ logNote: async () => ({ logged: "yes" }) });
    const run = await new InMemoryRunner().run("r-shape", (ctx) => runReactor(ctx, reactorInputFor(NOTES), { instances, recorder: createMemoryRecorder(), executionName: "r-shape", registries }));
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
        runner.run("same-name", (ctx) => runReactor(ctx, input, { instances, recorder: createMemoryRecorder(), executionName: "same-name", registries }));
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
        runner.run("same-name", (ctx) => runReactor(ctx, input, { instances, recorder: createMemoryRecorder(), executionName: "same-name", registries }), opts);
      // The first run stops after saving its trigger snapshot (it sits in action_0).
      const first = new InMemoryRunner();
      await go(first, { interruptAfterOps: 6 });
      const second = await go(new InMemoryRunner());
      expect(second.result).toMatchObject({ duplicate: true });
      expect(calls()).toBe(0);
      await first.resume("same-name");
      expect(calls()).toBe(2);
    });
  });

  describe("the run log", () => {
    const withActions = (actions: typeof NOTES.config.actions) => reactorInputFor({ ...NOTES, config: { ...NOTES.config, actions } });

    function setup(recorder: RunRecorder = createMemoryRecorder(), registries = TEST_REGISTRIES, runner = new InMemoryRunner()) {
      const instances = createMemoryInstanceStore();
      const start = (input = reactorInputFor(NOTES), opts = {}) =>
        runner.run("log", (ctx) => runReactor(ctx, input, { instances, registries, recorder, executionName: "log" }), opts);
      return { runner, instances, start };
    }

    it("has a record for the start, each action and the end", async () => {
      const recorder = createMemoryRecorder();
      const { instances, start } = setup(recorder);
      const input = reactorInputFor(NOTES);
      await start(input);
      const [row] = await instances.list();
      const [started, first, second, finished] = recorder.events;

      expect(recorder.events.map((event) => event.type)).toEqual([RUN_STARTED, ACTION_FINISHED, ACTION_FINISHED, RUN_FINISHED]);
      expect(recorder.events.map((event) => event.sequence)).toEqual(["000000", "000001", "000002", "000003"]);
      expect(started).toMatchObject({
        subject: row!.id,
        householdid: input.householdId,
        automationid: input.definition.id,
        data: {
          name: NOTES.name,
          version: 1,
          config: NOTES.config,
          eventId: input.event.id,
          eventSource: input.event.source,
          eventType: input.event.type,
          eventData: input.event.data,
        },
      });
      expect(first!.data).toEqual({ position: 0, actionType: "logNote", status: "done", startedAt: started!.time, output: { logged: true }, error: null });
      expect(second!.data).toMatchObject({ position: 1, startedAt: first!.time });
      expect(finished!.data).toEqual({ status: "done", error: null });
    });

    it("files every record under the run's start time", async () => {
      const starts = new Set<string>();
      const { start } = setup({ append: async (_event, runStartedAt) => void starts.add(runStartedAt) });
      await start();
      expect(starts.size).toBe(1);
    });

    it("says why an action failed", async () => {
      const recorder = createMemoryRecorder();
      await setup(recorder).start(withActions([{ order: 0, action: { type: "failAlways", message: "boom" } }]));
      expect(recorder.events.map((event) => event.data).slice(1)).toEqual([
        expect.objectContaining({ actionType: "failAlways", status: "failed", output: null, error: "boom" }),
        { status: "failed", error: "Action 0 (failAlways) failed: boom" },
      ]);
    });

    it("records a run whose config is invalid", async () => {
      const recorder = createMemoryRecorder();
      await setup(recorder).start(withActions([{ order: 0, action: { type: "nope" } }]));
      expect(recorder.events.map((event) => event.type)).toEqual([RUN_STARTED, RUN_FINISHED]);
      expect(recorder.events[1]!.data).toEqual({ status: "failed", error: expect.stringContaining('Unknown action type "nope"') });
    });

    it("is written as the run goes, not at the end", async () => {
      const recorder = createMemoryRecorder();
      const { runner, start } = setup(recorder, TEST_REGISTRIES, new InMemoryRunner({ suspendWaitsFromMs: 60_000 }));
      await start(reactorInputFor(WAIT_1H));
      expect(recorder.events.map((event) => event.type)).toEqual([RUN_STARTED]);
      await runner.resume("log");
      expect(recorder.events[1]!.data).toMatchObject({ actionType: "wait", status: "done", output: null });
      expect(recorder.events.at(-1)!.type).toBe(RUN_FINISHED);
    });

    it.each([3, 4, 8, 10])("has no repeats when the run is interrupted after %i steps", async (interruptAfterOps) => {
      const recorder = createMemoryRecorder();
      const { runner, start } = setup(recorder);
      await start(reactorInputFor(NOTES), { interruptAfterOps });
      await runner.resume("log");
      const ids = recorder.events.map((event) => event.id);
      expect(ids).toHaveLength(4);
      expect(new Set(ids).size).toBe(4);
    });

    it("never stops the automation: a log that can't be written fails the run only at the end", async () => {
      let calls = 0;
      const registries = registriesWith({ logNote: async () => ({ logged: (calls += 1) > 0 }) });
      const { instances, start } = setup({ append: async () => Promise.reject(new Error("no bucket")) }, registries);
      const run = await start();
      expect(calls).toBe(2);
      expect((await instances.list())[0]!.status).toBe("done");
      expect(run).toMatchObject({ status: "FAILED", error: "Run log incomplete: 4 record(s) could not be written" });
    });

    it("gives the automation's own error when both it and the log fail", async () => {
      const { start } = setup({ append: async () => Promise.reject(new Error("no bucket")) });
      const run = await start(withActions([{ order: 0, action: { type: "failAlways", message: "boom" } }]));
      expect(run.error).toBe("Action 0 (failAlways) failed: boom");
    });

    it("leaves out when an action started if the record before it was lost", async () => {
      const recorder = createMemoryRecorder();
      const { start } = setup({
        append: async (event, at) => (event.sequence === "000000" ? Promise.reject(new Error("no bucket")) : recorder.append(event, at)),
      });
      await start();
      expect(recorder.events.map((event) => event.sequence)).toEqual(["000001", "000002", "000003"]);
      expect(recorder.events[0]!.data).toMatchObject({ startedAt: null });
    });

    it("gets nothing from a duplicate run", async () => {
      const recorder = createMemoryRecorder();
      const { instances, start } = setup(recorder);
      const input = reactorInputFor(NOTES);
      await start(input);
      await new InMemoryRunner().run("log", (ctx) => runReactor(ctx, input, { instances, registries: TEST_REGISTRIES, recorder, executionName: "log" }));
      expect(recorder.events).toHaveLength(4);
    });
  });
});
