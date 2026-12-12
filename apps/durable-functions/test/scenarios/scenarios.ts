import type { CloudEvent } from "@maple/schema";
import { expect, it } from "vitest";
import { FAIL, NOTES, reactorInputFor, WAIT_1H, WAIT_SHORT } from "../fixtures.js";
import type { ScenarioHarness } from "./harness.js";

type PersistedSnapshot = { value?: unknown; context?: { error?: string | null } };
const snap = (stored: { snapshot: unknown } | null) => stored?.snapshot as PersistedSnapshot | undefined;

const summarize = (event: CloudEvent) => [event.type, (event.data as { status?: string }).status].filter(Boolean).join(" ");

/** The same scenarios on every harness (ADR 0001, item 8). */
export function defineScenarios(harness: ScenarioHarness, timeout?: number): void {
  it(`(a) runs actions to done [${harness.name}]`, async () => {
    const run = await harness.startReactor(reactorInputFor(NOTES));
    expect(run.status).toBe("SUCCEEDED");
    const stored = await harness.getSnapshot(run.instanceId!);
    expect(stored?.status).toBe("done");
    expect(snap(stored)?.value).toBe("done");
    if (run.records) expect(run.records.map(summarize)).toEqual(["Automation.Run.Started", "Automation.Action.Finished done", "Automation.Action.Finished done", "Automation.Run.Finished done"]);
  }, timeout);

  it(`(b) waits then finishes [${harness.name}]`, async () => {
    const run = await harness.startReactor(reactorInputFor(WAIT_SHORT));
    expect(run.status).toBe("SUCCEEDED");
    expect((await harness.getSnapshot(run.instanceId!))?.status).toBe("done");
  }, timeout);

  it(`(c) fails visibly after retries [${harness.name}]`, async () => {
    const run = await harness.startReactor(reactorInputFor(FAIL));
    expect(run.status).toBe("FAILED");
    expect(run.error).toContain("Action 1 (failAlways) failed");
    const stored = await harness.getSnapshot(run.instanceId!);
    expect(stored?.status).toBe("failed");
    expect(snap(stored)?.context?.error).toContain("failing on purpose");
    if (run.records) expect(run.records.map(summarize).slice(-2)).toEqual(["Automation.Action.Finished failed", "Automation.Run.Finished failed"]);
  }, timeout);

  if (harness.startTwice) {
    const startTwice = harness.startTwice.bind(harness);
    it(`(d) starts one run for a repeated name [${harness.name}]`, async () => {
      const result = await startTwice(reactorInputFor(NOTES));
      expect(result).toEqual({ firstStarted: true, secondStarted: false, instanceCount: 1 });
    }, timeout);
  }

  if (harness.startWaitingAndList) {
    const startWaitingAndList = harness.startWaitingAndList.bind(harness);
    it(`(e) lists a waiting run and reads its snapshot [${harness.name}]`, async () => {
      expect(await startWaitingAndList(reactorInputFor(WAIT_1H))).toEqual({ listed: true, status: "running" });
    }, timeout);
  }

  if (harness.interruptAndResume) {
    const interruptAndResume = harness.interruptAndResume.bind(harness);
    it(`(f) resumes after an interruption without repeating finished steps [${harness.name}]`, async () => {
      expect(await interruptAndResume(reactorInputFor(NOTES))).toEqual({ status: "done", logNoteCalls: 2 });
    }, timeout);
  }
}
