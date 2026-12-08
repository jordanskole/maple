import { describe, expect, it } from "vitest";
import { reactorInputFor, NOTES } from "../test/fixtures.js";
import { InMemoryRunner } from "./adapters/in-memory/run-context.js";
import { defaultActionHandlers, type ActionHandlers } from "./actions/handlers.js";
import { createMemoryInstanceStore } from "./instances/memory-store.js";
import { runReactor } from "./reactor.js";

describe("runReactor", () => {
  it("retries an action that throws once, then finishes, advancing the machine once", async () => {
    let calls = 0;
    const actions: ActionHandlers = {
      ...defaultActionHandlers,
      logNote: async () => {
        calls += 1;
        if (calls === 1) throw new Error("flaky");
        return { logged: true };
      },
    };
    const runner = new InMemoryRunner();
    const instances = createMemoryInstanceStore();
    const input = reactorInputFor({ ...NOTES, config: { ...NOTES.config, actions: [NOTES.config.actions[0]!] } });
    const run = await runner.run("r1", (ctx) => runReactor(ctx, input, { instances, actions, executionName: "r1" }));
    expect(run.status).toBe("SUCCEEDED");
    expect(calls).toBe(2);
    expect(run.ops.filter((op) => op === "run-machine-0")).toHaveLength(1);
  });

  it("fails the run, without running anything, when the config no longer validates", async () => {
    let calls = 0;
    const actions: ActionHandlers = { nope: async () => (calls += 1) };
    const runner = new InMemoryRunner();
    const instances = createMemoryInstanceStore();
    const input = reactorInputFor({ ...NOTES, config: { ...NOTES.config, actions: [{ order: 0, action: { type: "nope" } }] } });
    const run = await runner.run("r2", (ctx) => runReactor(ctx, input, { instances, actions, executionName: "r2" }));
    expect(run.status).toBe("FAILED");
    expect(run.error).toContain('Invalid automation config: Unknown action type "nope"');
    expect(calls).toBe(0);
    const [row] = await instances.list();
    expect(row?.status).toBe("failed");
  });
});
