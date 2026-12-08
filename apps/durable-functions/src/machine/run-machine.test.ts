import type { AutomationConfig } from "@maple/schema";
import { describe, expect, it } from "vitest";
import { runMachine } from "./run-machine.js";

const config: AutomationConfig = {
  trigger: { eventType: "Maple.Test.Triggered" },
  actions: [
    { order: 0, action: { type: "logNote", text: "a" } },
    { order: 1, action: { type: "logNote", text: "b" } },
  ],
};
const trigger = { type: "trigger.received" as const, event: { type: "Maple.Test.Triggered", id: "evt-1", payload: {} } };

describe("runMachine", () => {
  it("walks trigger, then each action.completed, to done", () => {
    let result = runMachine({ config, snapshot: null, event: trigger });
    expect(result).toMatchObject({ stateName: "action_0", status: "running" });
    result = runMachine({ config, snapshot: result.snapshot, event: { type: "action.completed" } });
    expect(result.stateName).toBe("action_1");
    result = runMachine({ config, snapshot: result.snapshot, event: { type: "action.completed" } });
    expect(result).toMatchObject({ stateName: "done", status: "done" });
  });

  it("reports failed after action.failed", () => {
    const started = runMachine({ config, snapshot: null, event: trigger });
    const failed = runMachine({ config, snapshot: started.snapshot, event: { type: "action.failed", error: "boom" } });
    expect(failed).toMatchObject({ stateName: "failed", status: "failed" });
  });

  it("returns a snapshot that survives a JSON round trip", () => {
    const started = runMachine({ config, snapshot: null, event: trigger });
    const restored = JSON.parse(JSON.stringify(started.snapshot));
    expect(runMachine({ config, snapshot: restored, event: { type: "action.completed" } }).stateName).toBe("action_1");
  });
});
