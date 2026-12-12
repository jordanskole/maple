import { describe, expect, it, vi } from "vitest";
import { TEST_HOUSEHOLD_ID } from "../test/fixtures.js";
import { reactorExecutionName } from "./run/execution-name.js";
import type { ReactorInput } from "./run/types.js";
import { runStarter, type StarterDeps } from "./starter.js";

const automationId = "01a252f3-3500-7000-8000-0000000000a1";
const scheduledAt = "2026-12-12T14:00:00.000Z";
const NOW = new Date("2026-12-12T20:30:00.000Z");
const automation = {
  householdId: TEST_HOUSEHOLD_ID,
  id: automationId,
  name: "Morning weather",
  enabled: true,
  enabledAt: "2026-12-01T00:00:00.000Z" as string | null,
  version: { id: "01a252f3-3501-7000-8000-0000000000a1", version: 3, config: { trigger: { eventType: "Core.Schedule.Fired" }, actions: [] } as unknown },
};

function setup(found: typeof automation | null = automation) {
  const startRun = vi.fn(async (_name: string, _input: ReactorInput) => {});
  const deps: StarterDeps = { loadAutomation: async () => found, startRun, now: () => NOW };
  return { deps, startRun };
}

describe("runStarter, from the schedule", () => {
  it("starts the latest version with a schedule event", async () => {
    const { deps, startRun } = setup();
    expect(await runStarter({ automationId, scheduledAt }, deps)).toEqual({ started: true });
    const [name, input] = startRun.mock.calls[0]!;
    expect(name).toBe(reactorExecutionName(automationId, `${automationId}/${scheduledAt}`));
    expect(input).toMatchObject({
      householdId: TEST_HOUSEHOLD_ID,
      definition: { id: automationId, name: "Morning weather" },
      version: automation.version,
      event: {
        type: "Core.Schedule.Fired",
        id: `${automationId}/${scheduledAt}`,
        source: `/households/${TEST_HOUSEHOLD_ID}/automations/${automationId}`,
        time: scheduledAt,
        householdid: TEST_HOUSEHOLD_ID,
        data: { scheduledAt, manual: false },
      },
    });
  });

  it("gives a redelivered call the same run name, however Scheduler writes the time", async () => {
    const { deps, startRun } = setup();
    await runStarter({ automationId, scheduledAt }, deps);
    await runStarter({ automationId, scheduledAt: "2026-12-12T14:00:00Z" }, deps);
    expect(startRun.mock.calls[1]![0]).toBe(startRun.mock.calls[0]![0]);
  });

  it.each([
    ["off", { ...automation, enabled: false }],
    ["missing", null],
    ["triggered by something else", { ...automation, version: { ...automation.version, config: { trigger: { eventType: "Maple.Test.Triggered" } } } }],
    ["not a config at all", { ...automation, version: { ...automation.version, config: null } }],
  ])("does nothing when the automation is %s", async (_name, found) => {
    const { deps, startRun } = setup(found as typeof automation | null);
    expect(await runStarter({ automationId, scheduledAt }, deps)).toEqual({ started: false });
    expect(startRun).not.toHaveBeenCalled();
  });
});

describe("runStarter, by hand", () => {
  const manualRunId = "01a252f3-3502-7000-8000-0000000000a1";

  it("runs an automation that is off, as of now", async () => {
    const { deps, startRun } = setup({ ...automation, enabled: false, enabledAt: null });
    expect(await runStarter({ automationId, manualRunId }, deps)).toEqual({ started: true });
    expect(startRun.mock.calls[0]![1].event).toMatchObject({
      id: `${automationId}/manual/${manualRunId}`,
      time: NOW.toISOString(),
      data: { scheduledAt: NOW.toISOString(), manual: true },
    });
  });
});

it.each([{}, { automationId }, { automationId, scheduledAt: "8am" }, { automationId: "x", scheduledAt }, null])("runStarter rejects %j", async (input) => {
  const { deps, startRun } = setup();
  await expect(runStarter(input as never, deps)).rejects.toThrow();
  expect(startRun).not.toHaveBeenCalled();
});
