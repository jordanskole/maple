import { scheduleFired } from "@maple/library";
import { ACTION_FINISHED, defineAction, RUN_FINISHED, RUN_STARTED, type ActionDef, type AppointmentSummary, type AutomationConfig, type Registries } from "@maple/schema";
import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { makeEvent, reactorInputFor, NOTES, WAIT_1H } from "../test/fixtures.js";
import { InMemoryRunner } from "./adapters/in-memory/run-context.js";
import { createMemoryHouseholdAccess } from "./household/memory.js";
import { createMemoryInstanceStore } from "./instances/memory-store.js";
import { runReactor } from "./reactor.js";
import { createMemoryRecorder } from "./records/memory-recorder.js";
import type { RunRecorder } from "./records/recorder.js";
import { registriesWith } from "../test/counting-actions.js";
import { runnerLibraries, TEST_REGISTRIES } from "./test-entries.js";

const household = () => createMemoryHouseholdAccess();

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
    const run = await runner.run("r1", (ctx) => runReactor(ctx, input, { instances, recorder: createMemoryRecorder(), executionName: "r1", household, registries }));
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
    await runner.run("r-key", (ctx) => runReactor(ctx, input, { instances: createMemoryInstanceStore(), recorder: createMemoryRecorder(), executionName: "reactor-abc", household, registries }));
    expect(keys).toEqual(["reactor-abc:action-0-logNote", "reactor-abc:action-0-logNote", "reactor-abc:action-1-logNote"]);
  });

  it("fails the run, without running anything, when the config no longer validates", async () => {
    let calls = 0;
    const registries = registriesWith({ logNote: async () => ({ logged: (calls += 1) > 0 }) });
    const runner = new InMemoryRunner();
    const instances = createMemoryInstanceStore();
    const input = reactorInputFor({ ...NOTES, config: { ...NOTES.config, actions: [{ order: 0, action: { type: "nope" } }] } });
    const run = await runner.run("r2", (ctx) => runReactor(ctx, input, { instances, recorder: createMemoryRecorder(), executionName: "r2", household, registries }));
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
        household,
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
    await runner.run("r3", (ctx) => runReactor(ctx, input, { instances, recorder: createMemoryRecorder(), executionName: "r3", household, registries: TEST_REGISTRIES }));
    const [row] = await instances.list();
    expect(await instances.get(row!.id)).toMatchObject({ status: "failed", error: "boom" });
  });

  it("fails an action whose result is not the shape it promised", async () => {
    const instances = createMemoryInstanceStore();
    const registries = registriesWith({ logNote: async () => ({ logged: "yes" }) });
    const run = await new InMemoryRunner().run("r-shape", (ctx) => runReactor(ctx, reactorInputFor(NOTES), { instances, recorder: createMemoryRecorder(), executionName: "r-shape", household, registries }));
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
        runner.run("same-name", (ctx) => runReactor(ctx, input, { instances, recorder: createMemoryRecorder(), executionName: "same-name", household, registries }));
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
        runner.run("same-name", (ctx) => runReactor(ctx, input, { instances, recorder: createMemoryRecorder(), executionName: "same-name", household, registries }), opts);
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

  describe("placeholders", () => {
    const ROOM = "01a252f3-3503-7000-8000-000000000001";

    /** Runs actions of the test's own: `look` gives `found`, and `say` posts its text. */
    function setup(found: { summary: string | null }, runner = new InMemoryRunner()) {
      const access = createMemoryHouseholdAccess();
      const recorder = createMemoryRecorder();
      const instances = createMemoryInstanceStore();
      const said: string[] = [];
      let looks = 0;
      const look = defineAction({
        type: "look",
        label: "Look",
        description: "Gives a result.",
        params: z.object({}),
        permission: "create:automation@household",
        output: z.object({ summary: z.string().nullable() }),
        async run() {
          looks += 1;
          return found;
        },
      });
      const say = defineAction({
        type: "say",
        label: "Say",
        description: "Posts its text.",
        params: z.object({ text: z.string().max(40) }),
        permission: "create:message@self",
        output: z.object({ messageId: z.string() }),
        async run({ text }, ctx) {
          said.push(text);
          return ctx.household.postMessage(ROOM, { body: text }, ctx.idempotencyKey);
        },
      });
      const sayMaybe = defineAction({ ...say, type: "sayMaybe", params: z.object({ text: z.string().min(1) }), filledParams: z.object({ text: z.string() }) });
      const registries: Registries = {
        events: TEST_REGISTRIES.events,
        actions: new Map<string, ActionDef>([...TEST_REGISTRIES.actions, ...[look, say, sayMaybe].map((def): [string, ActionDef] => [def.type, def as ActionDef])]),
      };
      const start = (actions: AutomationConfig["actions"], event = makeEvent()) =>
        runner.run("fill", (ctx) =>
          runReactor(ctx, reactorInputFor({ ...NOTES, config: { ...NOTES.config, actions } }, event), {
            instances,
            registries,
            recorder,
            executionName: "fill",
            household: () => access,
          }),
        );
      return { runner, recorder, access, said, start, looks: () => looks, bodies: () => access.posts.map((post) => post.body) };
    }

    const LOOK = { order: 0, name: "forecast", action: { type: "look" } };
    const say = (order: number, text: string) => ({ order, action: { type: "say", text } });

    it("fills a step's params from an earlier step's result", async () => {
      const t = setup({ summary: "Sunny" });
      const run = await t.start([LOOK, say(1, "{{forecast.summary}} today")]);
      expect(run.status).toBe("SUCCEEDED");
      expect(t.access.posts).toEqual([{ roomId: ROOM, body: "Sunny today", idempotencyKey: "fill:action-1-say" }]);
    });

    it("fills from the trigger's data and its time", async () => {
      const t = setup({ summary: null });
      await t.start([say(0, "{{trigger.note}} {{trigger.time}}")], makeEvent({ time: "2026-12-18T12:00:00.000Z", data: { note: "Hello" } }));
      expect(t.bodies()).toEqual(["Hello 2026-12-18T12:00:00.000Z"]);
    });

    it.each([["a string", "note"], ["a list", ["note"]], ["nothing", null]])("runs as before when the event's data is %s, with the trigger's time still there", async (_what, data) => {
      const event = makeEvent({ time: "2026-12-18T12:00:00.000Z", data });
      expect(await setup({ summary: null }).start(NOTES.config.actions, event)).toMatchObject({ status: "SUCCEEDED" });
      const t = setup({ summary: null });
      await t.start([say(0, "{{trigger.time}}")], event);
      expect(t.bodies()).toEqual(["2026-12-18T12:00:00.000Z"]);
    });

    it("takes a result with an optional field that is undefined, which an adapter may give before saving it as JSON", async () => {
      const look = defineAction({
        type: "logNote",
        label: "Look",
        description: "Gives a result with an empty optional field.",
        params: z.object({ text: z.string() }),
        permission: "create:automation@household",
        output: z.object({ text: z.string(), extra: z.string().optional() }),
        run: async ({ text }) => ({ text: `${text}!`, extra: undefined }),
      });
      const registries: Registries = { events: TEST_REGISTRIES.events, actions: new Map([["logNote", look as ActionDef]]) };
      const recorder = createMemoryRecorder();
      const actions = [
        { order: 0, name: "first", action: { type: "logNote", text: "a" } },
        { order: 1, action: { type: "logNote", text: "{{first.text}}" } },
      ];
      const run = await new InMemoryRunner().run("raw", (ctx) =>
        runReactor({ ...ctx, step: (_name, fn) => fn() }, reactorInputFor({ ...NOTES, config: { ...NOTES.config, actions } }), {
          instances: createMemoryInstanceStore(),
          registries,
          recorder,
          executionName: "raw",
          household,
        }),
      );
      expect(run.status).toBe("SUCCEEDED");
      expect(recorder.events.at(-2)!.data).toMatchObject({ output: { text: "a!!" } });
    });

    it("finds each result by step name, whatever order the steps were saved in", async () => {
      const t = setup({ summary: "Sunny" });
      await t.start([say(7, "{{forecast.summary}}"), { ...LOOK, order: 3 }]);
      expect(t.bodies()).toEqual(["Sunny"]);
    });

    it("fills once: a placeholder inside a value is posted as it was typed", async () => {
      const t = setup({ summary: "{{trigger.note}}" });
      await t.start([LOOK, say(1, "{{forecast.summary}}")]);
      expect(t.bodies()).toEqual(["{{trigger.note}}"]);
    });

    it("fails the action, naming the placeholder, when a value is missing", async () => {
      const t = setup({ summary: null });
      const run = await t.start([LOOK, say(1, "{{forecast.summary}} today")]);
      expect(run).toMatchObject({ status: "FAILED", error: "Action 1 (say) failed: {{forecast.summary}} has no value" });
      expect(t.recorder.events.at(-2)!.data).toMatchObject({ actionType: "say", status: "failed", error: "{{forecast.summary}} has no value" });
      expect(t.said).toEqual([]);
    });

    it("fails the action when a filled value breaks the params schema", async () => {
      const t = setup({ summary: "x".repeat(41) });
      const run = await t.start([LOOK, say(1, "{{forecast.summary}}")]);
      expect(run.status).toBe("FAILED");
      expect(t.recorder.events.at(-2)!.data).toMatchObject({ status: "failed", error: expect.stringMatching(/^text: Too big/) });
      expect(t.said).toEqual([]);
    });

    it("checks filled params with the action's filledParams when it has them, and saved ones still with params", async () => {
      const t = setup({ summary: "" });
      const run = await t.start([LOOK, { order: 1, action: { type: "sayMaybe", text: "{{forecast.summary}}" } }]);
      expect(run.status).toBe("SUCCEEDED");
      expect(t.said).toEqual([""]);
      const blank = await setup({ summary: "" }).start([LOOK, { order: 1, action: { type: "sayMaybe", text: "" } }]);
      expect(blank.error).toContain("Invalid automation config: Action at order 1 (sayMaybe): text:");
    });

    it("sees the same results after the run was suspended, without running the step again", async () => {
      const t = setup({ summary: "Sunny" }, new InMemoryRunner({ suspendWaitsFromMs: 60_000 }));
      await t.start([LOOK, { order: 1, action: { type: "wait", durationMs: 3_600_000 } }, say(2, "{{forecast.summary}} later")]);
      expect(t.bodies()).toEqual([]);
      await t.runner.resume("fill");
      expect(t.bodies()).toEqual(["Sunny later"]);
      expect(t.looks()).toBe(1);
    });

    it("runs an old config, with no names and no placeholders, through the same steps as before", async () => {
      const t = setup({ summary: null });
      const run = await t.start(NOTES.config.actions);
      expect(run.status).toBe("SUCCEEDED");
      // Runs in flight during a deploy are replayed against these names.
      expect(run.ops).toEqual([
        "load-instance",
        "run-start-time",
        "record-000000",
        "validate-config",
        "run-machine-trigger",
        "save-snapshot-trigger",
        "action-0-logNote",
        "run-machine-0",
        "save-snapshot-0",
        "record-000001",
        "action-1-logNote",
        "run-machine-1",
        "save-snapshot-1",
        "record-000002",
        "record-000003",
      ]);
    });
  });

  describe("a message whose text lists the day's appointments", () => {
    const ROOM = "01a252f3-3503-7000-8000-000000000001";
    const DENTIST = { title: "Dentist (Dr. A)", time: "9:00 AM", location: "", people: [] };
    const heading = "Today: {{appointments.count}}";

    async function post(items: AppointmentSummary[], card?: { v: 1; blocks: { type: "heading"; text: string }[] }) {
      const access = createMemoryHouseholdAccess({ timeZone: "America/Chicago", appointments: { "2026-12-18": items } });
      const text = "{{#each appointments.items}}{{this.time}} {{this.title}}\n{{/each}}";
      const actions = [
        { order: 0, name: "appointments", action: { type: "getAppointments", day: "today" } },
        { order: 1, action: { type: "postMessage", room: ROOM, text, ...(card && { card }) } },
      ];
      const input = reactorInputFor({ ...NOTES, config: { ...NOTES.config, actions } }, makeEvent({ time: "2026-12-18T13:00:00.000Z" }));
      const run = await new InMemoryRunner().run("post", (ctx) =>
        runReactor(ctx, input, {
          instances: createMemoryInstanceStore(),
          registries: TEST_REGISTRIES,
          recorder: createMemoryRecorder(),
          executionName: "post",
          household: () => access,
        }),
      );
      return { run, posts: access.posts };
    }

    it("posts the text and the card on a day with something on", async () => {
      const { run, posts } = await post([DENTIST], { v: 1, blocks: [{ type: "heading", text: heading }] });
      expect(run.status).toBe("SUCCEEDED");
      expect(posts).toMatchObject([{ body: "9:00 AM Dentist \\(Dr\\. A\\)", card: { blocks: [{ text: "Today: 1" }] } }]);
    });

    it("still posts the card on a day with nothing on, with the card's words as the body", async () => {
      const { run, posts } = await post([], { v: 1, blocks: [{ type: "heading", text: heading }] });
      expect(run.status).toBe("SUCCEEDED");
      expect(posts).toMatchObject([{ body: "Today: 0", card: { blocks: [{ type: "heading", text: "Today: 0" }] } }]);
    });

    it("says what happened when there is no card either", async () => {
      const { run, posts } = await post([]);
      expect(run).toMatchObject({ status: "FAILED", error: "Action 1 (postMessage) failed: Nothing to post: the message came out empty" });
      expect(posts).toEqual([]);
    });
  });

  describe("the run log", () => {
    const withActions = (actions: typeof NOTES.config.actions) => reactorInputFor({ ...NOTES, config: { ...NOTES.config, actions } });

    function setup(recorder: RunRecorder = createMemoryRecorder(), registries = TEST_REGISTRIES, runner = new InMemoryRunner()) {
      const instances = createMemoryInstanceStore();
      const start = (input = reactorInputFor(NOTES), opts = {}) =>
        runner.run("log", (ctx) => runReactor(ctx, input, { instances, registries, recorder, executionName: "log", household }), opts);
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
      await new InMemoryRunner().run("log", (ctx) => runReactor(ctx, input, { instances, registries: TEST_REGISTRIES, recorder, executionName: "log", household }));
      expect(recorder.events).toHaveLength(4);
    });
  });
});

describe("an automation switched off while its run waits", () => {
  async function wakeUp({ enabled, manual }: { enabled: boolean; manual?: boolean }) {
    let on = true;
    const said: string[] = [];
    const runner = new InMemoryRunner({ suspendWaitsFromMs: 60_000 });
    const recorder = createMemoryRecorder();
    const instances = createMemoryInstanceStore({ enabled: () => on });
    const registries = registriesWith({ logNote: async ({ text }) => ({ logged: said.push(String(text)) > 0 }) });
    const event = manual === undefined ? makeEvent() : makeEvent({ type: scheduleFired.type, data: { scheduledAt: "2026-12-18T13:00:00.000Z", manual } });
    const trigger = { eventType: event.type, ...(manual !== undefined && { time: "07:00", timeZone: "America/Chicago" }) };
    const input = reactorInputFor({ ...WAIT_1H, config: { ...WAIT_1H.config, trigger } }, event);
    await runner.run("off", (ctx) => runReactor(ctx, input, { instances, registries, recorder, household, executionName: "off" }));
    on = enabled;
    return { run: await runner.resume("off"), said, recorder, instances };
  }
  const STOPPED = "Stopped: this automation was switched off while it was waiting";

  it.each([undefined, false])("stops the run before the next action (by hand: %s)", async (manual) => {
    const { run, said, recorder, instances } = await wakeUp({ enabled: false, manual });
    expect(run.status).toBe("FAILED");
    expect(said).toEqual([]);
    expect(recorder.events.slice(1).map((event) => event.data)).toEqual([
      expect.objectContaining({ actionType: "wait", status: "failed", error: STOPPED }),
      { status: "failed", error: `Action 0 (wait) failed: ${STOPPED}` },
    ]);
    expect(await instances.list("failed")).toHaveLength(1);
  });

  it("carries on when it is on as the wait ends", async () => {
    const { run, said } = await wakeUp({ enabled: true });
    expect(run.status).toBe("SUCCEEDED");
    expect(said).toEqual(["after an hour"]);
  });

  it("carries on when a person started the run, since that works while it is off", async () => {
    const { run, said } = await wakeUp({ enabled: false, manual: true });
    expect(run.status).toBe("SUCCEEDED");
    expect(said).toEqual(["after an hour"]);
  });
});

describe("waiting until a time", () => {
  const until = { order: 0, action: { type: "waitUntil", time: "17:00", days: ["tue", "thu"], timeZone: "America/Chicago" } };

  afterEach(() => void vi.useRealTimers());

  it("waits as long as it is until the next match, reading the clock once, then goes on", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-18T15:00:00Z") });
    const said: string[] = [];
    const runner = new InMemoryRunner({ suspendWaitsFromMs: 60_000 });
    const registries = registriesWith({ logNote: async ({ text }) => ({ logged: said.push(String(text)) > 0 }) });
    const input = reactorInputFor({ ...WAIT_1H, config: { ...WAIT_1H.config, actions: [until, WAIT_1H.config.actions[1]!] } });
    const deps = { instances: createMemoryInstanceStore(), registries, recorder: createMemoryRecorder(), household, executionName: "until" };
    await runner.run("until", (ctx) => runReactor(ctx, input, deps));
    // Friday 9:00 AM to Tuesday 5:00 PM.
    expect(runner.waits).toEqual([(4 * 24 + 8) * 3_600_000]);
    expect(said).toEqual([]);

    vi.setSystemTime(new Date("2026-12-22T23:00:01Z"));
    const run = await runner.resume("until");
    expect(run.status).toBe("SUCCEEDED");
    expect(runner.waits).toHaveLength(1);
    expect(said).toEqual(["after an hour"]);
  });

  it("stops when the automation was switched off meanwhile", async () => {
    const input = reactorInputFor({ ...WAIT_1H, config: { ...WAIT_1H.config, actions: [until] } });
    const deps = { instances: createMemoryInstanceStore({ enabled: () => false }), registries: TEST_REGISTRIES, recorder: createMemoryRecorder(), household, executionName: "until" };
    const run = await new InMemoryRunner().run("until", (ctx) => runReactor(ctx, input, deps));
    expect(run.error).toBe("Action 0 (waitUntil) failed: Stopped: this automation was switched off while it was waiting");
  });
});
