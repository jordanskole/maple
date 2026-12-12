import { createEvent, PLACEHOLDER_HOUSEHOLD, type CloudEvent } from "@maple/schema";
import { v7 as uuidv7 } from "uuid";
import type { ReactorInput } from "../src/run/types.js";

export const TEST_HOUSEHOLD_ID = PLACEHOLDER_HOUSEHOLD.id;

export type TestAutomation = {
  definitionId: string;
  versionId: string;
  name: string;
  config: { trigger: { eventType: string }; actions: Array<{ order: number; action: Record<string, unknown> & { type: string } }> };
};

const trigger = { eventType: "Maple.Test.Triggered" };

function automation(n: number, name: string, actions: TestAutomation["config"]["actions"]): TestAutomation {
  const suffix = n.toString(16).padStart(2, "0");
  return {
    definitionId: `01a252f3-3500-7000-8000-0000000000${suffix}`,
    versionId: `01a252f3-3501-7000-8000-0000000000${suffix}`,
    name,
    config: { trigger, actions },
  };
}

/** Test automations with fixed ids, so the cloud tests and the Neon seed agree. */
export const NOTES = automation(1, "Test: two notes", [
  { order: 0, action: { type: "logNote", text: "first note" } },
  { order: 1, action: { type: "logNote", text: "second note" } },
]);
export const WAIT_SHORT = automation(2, "Test: short wait", [
  { order: 0, action: { type: "wait", durationMs: 2000 } },
  { order: 1, action: { type: "logNote", text: "after a short wait" } },
]);
export const FAIL = automation(3, "Test: fails", [
  { order: 0, action: { type: "logNote", text: "before failing" } },
  { order: 1, action: { type: "failAlways", message: "failing on purpose" } },
]);
export const WAIT_1H = automation(4, "Test: one-hour wait", [
  { order: 0, action: { type: "wait", durationMs: 3_600_000 } },
  { order: 1, action: { type: "logNote", text: "after an hour" } },
]);
export const WAIT_3H = automation(5, "Test: three-hour wait", [
  { order: 0, action: { type: "wait", durationMs: 10_800_000 } },
  { order: 1, action: { type: "logNote", text: "after three hours" } },
]);

export const TEST_AUTOMATIONS = [NOTES, WAIT_SHORT, FAIL, WAIT_1H, WAIT_3H];

export function makeEvent(overrides: Partial<CloudEvent> = {}): CloudEvent {
  const householdid = overrides.householdid ?? TEST_HOUSEHOLD_ID;
  return createEvent({
    id: uuidv7(),
    source: `/households/${householdid}/test`,
    type: "Maple.Test.Triggered",
    time: new Date().toISOString(),
    householdid,
    data: { note: "test" },
    ...overrides,
  });
}

export function reactorInputFor(automation: TestAutomation, event: CloudEvent = makeEvent()): ReactorInput {
  return {
    householdId: TEST_HOUSEHOLD_ID,
    definition: { id: automation.definitionId, name: automation.name },
    version: { id: automation.versionId, version: 1, config: automation.config },
    event,
  };
}
