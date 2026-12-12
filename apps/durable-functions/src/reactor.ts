import { getActionForState, validateAutomationConfig, type AutomationConfig, type Registries } from "@maple/schema";
import type { InstanceStore } from "./instances/store.js";
import { runMachine, type RunMachineResult } from "./machine/run-machine.js";
import type { ReactorInput, ReactorResult, RunContext } from "./run/types.js";

/** `registries` decide which events and actions a config may use (see runnerLibraries), and hold what each action does. */
export type ReactorDeps = { instances: InstanceStore; registries: Registries; executionName: string };

type Validation = { ok: true; config: AutomationConfig } | { ok: false; issues: string[] };

function actionIndex(stateName: string): number {
  const match = /^action_(\d+)$/.exec(stateName);
  if (!match) throw new Error(`State "${stateName}" is not an action state`);
  return Number(match[1]);
}

function messageOf(error: unknown): string {
  if (error instanceof Error) {
    const cause = (error as Error & { cause?: unknown }).cause;
    return cause instanceof Error ? cause.message : error.message;
  }
  return String(error);
}

/**
 * Prior Art's reactor: walk one automation run from its trigger to the end. The
 * machine is the progress tracker; the snapshot is saved after every machine step.
 * Each phase is a named step, so a resumed run replays them from their saved results.
 */
export async function runReactor(ctx: RunContext, input: ReactorInput, deps: ReactorDeps): Promise<ReactorResult> {
  const { instances, registries, executionName } = deps;

  const instance = await ctx.step("load-instance", () =>
    instances.loadOrCreate({
      definitionId: input.definition.id,
      versionId: input.version.id,
      householdId: input.householdId,
      triggerEventId: input.event.id,
      executionName,
      runId: ctx.runId,
    }),
  );
  // Another run already owns this automation and event (a redelivery, or a start
  // that raced): stop before running anything, so no action runs twice.
  if (!instance.owner) return { instanceId: instance.id, status: instance.status, duplicate: true };

  const validation = await ctx.step<Validation>("validate-config", async () => {
    const result = validateAutomationConfig(input.version.config, registries);
    return result.ok ? { ok: true, config: result.config } : { ok: false, issues: result.issues };
  });
  if (!validation.ok) {
    await ctx.step("save-snapshot-invalid", async () => {
      await instances.save(instance.id, null, "failed", `Invalid automation config: ${validation.issues.join("; ")}`);
      return null;
    });
    // Fail the run, as an action failure does, so it is listed as failed.
    throw new Error(`Invalid automation config: ${validation.issues.join("; ")}`);
  }
  const { config } = validation;

  const save = (name: string, result: RunMachineResult, error: string | null = null) =>
    ctx.step(name, async () => {
      await instances.save(instance.id, result.snapshot, result.status, error);
      return null;
    });

  let machine = await ctx.step("run-machine-trigger", async () =>
    runMachine({
      config,
      snapshot: instance.snapshot,
      event: { type: "trigger.received", event: { type: input.event.type, id: input.event.id, data: input.event.data } },
    }),
  );
  await save("save-snapshot-trigger", machine);

  while (machine.status === "running") {
    const n = actionIndex(machine.stateName);
    const action = getActionForState(machine.stateName, config);
    if (!action) throw new Error(`No action for state "${machine.stateName}"`);
    const { type, ...params } = action;

    let failure: string | null = null;
    if (type === "wait") {
      await ctx.wait(`wait-${n}`, Number(params.durationMs));
    } else {
      try {
        const stepName = `action-${n}-${type}`;
        const def = registries.actions.get(type);
        const result = await ctx.step(stepName, async () => {
          if (!def?.run) throw new Error(`Nothing runs action type "${type}"`);
          return (await def.run(params, { event: input.event, idempotencyKey: `${executionName}:${stepName}` })) ?? null;
        });
        // Outside the step, so a result of the wrong shape does not repeat the action.
        if (!def?.output?.safeParse(result).success) throw new Error(`Action "${type}" returned an unexpected result`);
      } catch (error) {
        failure = messageOf(error);
      }
    }

    const snapshot = machine.snapshot;
    machine = await ctx.step(`run-machine-${n}`, async () =>
      runMachine({
        config,
        snapshot,
        event: failure === null ? { type: "action.completed" } : { type: "action.failed", error: failure },
      }),
    );
    await save(`save-snapshot-${n}`, machine, failure);

    if (failure !== null) throw new Error(`Action ${n} (${type}) failed: ${failure}`);
  }

  return { instanceId: instance.id, status: machine.status };
}
