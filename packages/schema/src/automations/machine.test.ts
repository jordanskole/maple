import { describe, expect, it } from "vitest";
import { createActor } from "xstate";
import type { AutomationConfig } from "./definition.js";
import { createAutomationMachine, createMachineConfig, getActionForState } from "./machine.js";

const config: AutomationConfig = {
  trigger: { eventType: "Test.Thing.Happened" },
  actions: [
    { order: 1, action: { type: "noteIt", text: "second" } },
    { order: 0, action: { type: "noteIt", text: "first" } },
  ],
};

const trigger = { type: "Test.Thing.Happened", id: "evt-1", payload: { n: 1 } };

describe("createMachineConfig", () => {
  it("builds idle, one state per action, and done", () => {
    expect(Object.keys(createMachineConfig(config).states ?? {})).toEqual([
      "idle",
      "action_0",
      "action_1",
      "done",
      "failed",
    ]);
  });
});

describe("getActionForState", () => {
  it("maps action states to actions in order", () => {
    expect(getActionForState("action_0", config)).toEqual({ type: "noteIt", text: "first" });
    expect(getActionForState("action_1", config)).toEqual({ type: "noteIt", text: "second" });
  });

  it("returns null for states that are not actions", () => {
    expect(getActionForState("done", config)).toBeNull();
    expect(getActionForState("idle", config)).toBeNull();
    expect(getActionForState("action_9", config)).toBeNull();
  });
});

describe("createAutomationMachine", () => {
  it("steps from the trigger through each action to done", () => {
    const actor = createActor(createAutomationMachine(config)).start();
    actor.send({ type: "trigger.received", event: trigger });
    expect(actor.getSnapshot().value).toBe("action_0");
    actor.send({ type: "action.completed" });
    actor.send({ type: "action.completed" });
    const snapshot = actor.getSnapshot();
    expect(snapshot.status).toBe("done");
    expect(snapshot.context.trigger?.id).toBe("evt-1");
  });

  it("action.failed from action_0 goes to failed with the error in context", () => {
    const actor = createActor(createAutomationMachine(config)).start();
    actor.send({ type: "trigger.received", event: trigger });
    actor.send({ type: "action.failed", error: "boom" });
    const snapshot = actor.getSnapshot();
    expect(snapshot.value).toBe("failed");
    expect(snapshot.status).toBe("done");
    expect(snapshot.context.error).toBe("boom");
  });

  it("ignores action.completed while idle", () => {
    const actor = createActor(createAutomationMachine(config)).start();
    actor.send({ type: "action.completed" });
    expect(actor.getSnapshot().value).toBe("idle");
  });
});
