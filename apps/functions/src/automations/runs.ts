import { latestRunEvents, type FileStore } from "@maple/datasets";
import type { PrismaClient } from "@maple/prisma";
import {
  ACTION_FINISHED,
  ActionFinishedDataSchema,
  AutomationInstanceStatusSchema,
  RUN_FINISHED,
  RUN_STARTED,
  RunFinishedDataSchema,
  RunStartedDataSchema,
  type AutomationInstanceStatus,
  type AutomationRun,
  type CloudEvent,
} from "@maple/schema";
import { z } from "zod";
import type { Caller } from "../shared/caller.js";
import { findAutomation } from "./automations.js";

const RUNS_SHOWN = 50;

/** Only what the log needs of a config, which may be one that failed validation. */
const ActionTypesSchema = z.object({ actions: z.array(z.object({ order: z.number(), action: z.object({ type: z.string() }) })) });

function actionTypes(config: unknown): string[] {
  const parsed = ActionTypesSchema.safeParse(config);
  return parsed.success ? parsed.data.actions.sort((a, b) => a.order - b.order).map(({ action }) => action.type) : [];
}

type InstanceState = { status: AutomationInstanceStatus; error: string | null; updatedAt: Date };

/**
 * How long to wait for a finished run's last records. The runner marks the instance finished just before it writes them,
 * and the app stops asking about a finished run, so one shown too soon would never get its results.
 */
const LAST_RECORDS_MS = 30_000;

function toRun(id: string, records: CloudEvent[], instance: InstanceState | undefined, now: Date): AutomationRun | null {
  const first = records.find((event) => event.type === RUN_STARTED);
  const start = RunStartedDataSchema.safeParse(first?.data);
  if (!first || !start.success) return null;

  const last = records.find((event) => event.type === RUN_FINISHED);
  const end = RunFinishedDataSchema.safeParse(last?.data).data;
  // The instance decides: a record that couldn't be written must not leave a finished run looking stuck.
  // With neither, nothing says it is still going: "running" would be shown, and asked about again, for good.
  const writing = !last && instance !== undefined && now.getTime() - instance.updatedAt.getTime() < LAST_RECORDS_MS;
  const status = writing ? "running" : (instance?.status ?? end?.status ?? "failed");

  const finished = new Map(
    records.flatMap((event) => {
      const data = event.type === ACTION_FINISHED ? ActionFinishedDataSchema.safeParse(event.data).data : undefined;
      return data ? [[data.position, { ...data, finishedAt: event.time }] as const] : [];
    }),
  );
  const failed = [...finished.values()].some((action) => action.status === "failed");
  const current = status === "running" && !failed ? Math.max(-1, ...finished.keys()) + 1 : null;

  return {
    id,
    status,
    startedAt: first.time,
    finishedAt: last?.time ?? null,
    error: end?.error ?? (writing ? null : instance?.error) ?? null,
    trigger: { type: start.data.eventType, data: start.data.eventData },
    actions: actionTypes(start.data.config).map((type, position) => {
      const done = finished.get(position);
      if (done) {
        const { status, startedAt, finishedAt, output, error } = done;
        return { position, type, status, startedAt, finishedAt, output, error };
      }
      const running = position === current;
      return {
        position,
        type,
        // A done run did every action, so one without a record is done too: only its record is missing.
        status: running ? "running" : status === "done" ? "done" : "pending",
        // There is no "started" record: an action starts when the record before it is written.
        startedAt: running ? records.at(-1)!.time : null,
        finishedAt: null,
        output: null,
        error: null,
      };
    }),
  };
}

/** Put runs together from their records, keeping the order the runs come in. A run with no start record is left out. */
export function toRuns(events: CloudEvent[], instances: ReadonlyMap<string, InstanceState>, now: Date): AutomationRun[] {
  const byRun = new Map<string, CloudEvent[]>();
  for (const event of events) {
    if (!event.subject) continue;
    byRun.set(event.subject, [...(byRun.get(event.subject) ?? []), event]);
  }
  return [...byRun].flatMap(([id, records]) => toRun(id, records, instances.get(id), now) ?? []);
}

export type RunsDeps = { prisma: PrismaClient; store: FileStore };

/** The automation's latest runs, newest first, including any in progress. */
export async function listRuns({ prisma, store }: RunsDeps, caller: Caller, id: string): Promise<AutomationRun[]> {
  // Checks the household before the id goes into a path.
  const automation = await findAutomation(prisma, caller, id);
  const records = await latestRunEvents(store, { householdId: caller.householdId, automationId: automation.id, limit: RUNS_SHOWN });
  // A run's id is its instance's. Postgres refuses the whole query for one that isn't a UUID.
  const events = records.filter((event) => z.uuid().safeParse(event.subject).success);
  const ids = [...new Set(events.map((event) => event.subject!))];
  const rows = await prisma.automationInstance.findMany({ where: { id: { in: ids }, definitionId: automation.id }, select: { id: true, status: true, error: true, updatedAt: true } });
  const instances = rows.flatMap((row) => {
    // Without a status we know, the run's own records decide.
    const status = AutomationInstanceStatusSchema.safeParse(row.status);
    return status.success ? [[row.id, { status: status.data, error: row.error, updatedAt: row.updatedAt }] as const] : [];
  });
  return toRuns(events, new Map(instances), new Date());
}
