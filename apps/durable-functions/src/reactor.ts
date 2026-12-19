import { nextOccurrence, scheduleFired, ScheduleSettingsSchema, waitUntil } from "@maple/library";
import {
  ACTION_FINISHED,
  fillParams,
  getStepForState,
  RUN_FINISHED,
  ResultObjectSchema,
  ResultValueSchema,
  RUN_STARTED,
  validateAutomationConfig,
  type ActionDef,
  type AutomationConfig,
  type CloudEvent,
  type HouseholdAccess,
  type PlaceholderScope,
  type Registries,
  type ResultObject,
} from "@maple/schema";
import type { InstanceStore } from "./instances/store.js";
import { runMachine, type RunMachineResult } from "./machine/run-machine.js";
import { openRunLog, type RunRecorder } from "./records/recorder.js";
import type { ReactorInput, ReactorResult, RunContext } from "./run/types.js";

/**
 * `registries` decide which events and actions a config may use (see runnerLibraries), and hold what each action does.
 * `household` gives a run's actions the household they act in; making it must do no I/O, since it is called on every replay.
 */
export type ReactorDeps = {
  instances: InstanceStore;
  registries: Registries;
  recorder: RunRecorder;
  executionName: string;
  household(input: ReactorInput): HouseholdAccess;
};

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

/** Checks a step's filled-in params, so a value from another step must pass the action's limits too. */
function parseParams(def: ActionDef, params: ResultObject) {
  const result = (def.filledParams ?? def.params).safeParse(params);
  if (result.success) return result.data;
  throw new Error(result.error.issues.map((issue) => `${issue.path.join(".") || "params"}: ${issue.message}`).join("; "));
}

/** Started with "Run now", which works while an automation is off. */
function startedByHand({ type, data }: CloudEvent): boolean {
  return type === scheduleFired.type && scheduleFired.data.safeParse(data).data?.manual === true;
}

/**
 * Prior Art's reactor: walk one automation run from its trigger to the end. The
 * machine is the progress tracker; the snapshot is saved after every machine step.
 * Each phase is a named step, so a resumed run replays them from their saved results.
 * The run log gets a record at the start, after each action and at the end.
 */
export async function runReactor(ctx: RunContext, input: ReactorInput, deps: ReactorDeps): Promise<ReactorResult> {
  const { instances, registries, recorder, executionName } = deps;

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

  const { definition, version, event, householdId } = input;
  const log = await openRunLog(ctx, recorder, { householdId, automationId: definition.id, runId: instance.id });
  await log.append(RUN_STARTED, {
    name: definition.name,
    version: version.version,
    config: version.config,
    eventId: event.id,
    eventSource: event.source,
    eventType: event.type,
    eventData: event.data,
  });
  /** Fail the run, so it is listed as failed. */
  const fail = async (error: string): Promise<never> => {
    await log.append(RUN_FINISHED, { status: "failed", error });
    throw new Error(error);
  };

  const validation = await ctx.step<Validation>("validate-config", async () => {
    const result = validateAutomationConfig(input.version.config, registries);
    return result.ok ? { ok: true, config: result.config } : { ok: false, issues: result.issues };
  });
  if (!validation.ok) {
    const error = `Invalid automation config: ${validation.issues.join("; ")}`;
    await ctx.step("save-snapshot-invalid", async () => {
      await instances.save(instance.id, null, "failed", error);
      return null;
    });
    return fail(error);
  }
  const { config } = validation;

  const save = (name: string, result: RunMachineResult, error: string | null = null) =>
    ctx.step(name, async () => {
      await instances.save(instance.id, result.snapshot, result.status, error);
      return null;
    });

  const household = deps.household(input);
  // What placeholders can read. Built only from the run's input and saved step results, so a replay rebuilds the same one.
  // Event data that isn't a JSON object offers nothing but the time, and must not fail an automation that doesn't use it.
  const scope: PlaceholderScope = { trigger: { ...ResultObjectSchema.safeParse(event.data).data, time: event.time } };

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
    const step = getStepForState(machine.stateName, config);
    if (!step) throw new Error(`No action for state "${machine.stateName}"`);
    const { name, action } = step;
    const { type, ...params } = action;

    const startedAt = log.lastWrittenAt();
    let failure: string | null = null;
    let output: unknown = null;
    try {
      if (type === "wait" || type === waitUntil.type) {
        // Durable waits take a length of time, so the clock is read once, in a step.
        const durationMs =
          type === "wait"
            ? Number(params.durationMs)
            : await ctx.step(`wait-length-${n}`, async () => {
                const now = new Date();
                return nextOccurrence(ScheduleSettingsSchema.parse(params), now).getTime() - now.getTime();
              });
        await ctx.wait(`wait-${n}`, durationMs);
        const goOn = startedByHand(event) || (await ctx.step(`still-on-${n}`, () => instances.isEnabled(instance.id)));
        if (!goOn) throw new Error("Stopped: this automation was switched off while it was waiting");
      } else {
        const stepName = `action-${n}-${type}`;
        const def = registries.actions.get(type);
        const result = await ctx.step(stepName, async () => {
          if (!def?.run) throw new Error(`Nothing runs action type "${type}"`);
          const filled = parseParams(def, fillParams(ResultObjectSchema.parse(params), scope, def.params));
          return (await def.run(filled, { event, idempotencyKey: `${executionName}:${stepName}`, household })) ?? null;
        });
        // Outside the step, so a result of the wrong shape does not repeat the action.
        if (!def?.output?.safeParse(result).success) throw new Error(`Action "${type}" returned an unexpected result`);
        output = result;
        // The action has run and its result passed, so one that isn't JSON doesn't fail it: a placeholder for it says it has no value.
        const value = ResultValueSchema.safeParse(result);
        if (name !== undefined && value.success) scope[name] = value.data;
      }
    } catch (error) {
      failure = messageOf(error);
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

    await log.append(ACTION_FINISHED, {
      position: n,
      actionType: type,
      status: failure === null ? "done" : "failed",
      startedAt,
      output,
      error: failure,
    });

    if (failure !== null) return fail(`Action ${n} (${type}) failed: ${failure}`);
  }

  await log.append(RUN_FINISHED, { status: "done", error: null });
  // The automation did its work, so the instance, which the app shows, stays "done". Failing the execution is the alarm for us.
  // A failed run needs no second alarm: it has failed already, with the automation's own error, and each lost record is in the logs.
  if (log.lost() > 0) throw new Error(`Run log incomplete: ${log.lost()} record(s) could not be written`);

  return { instanceId: instance.id, status: machine.status };
}
