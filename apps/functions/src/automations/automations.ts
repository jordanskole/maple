import { randomUUID } from "node:crypto";
import { registries, scheduleFired, ScheduleSettingsSchema, type ScheduleSettings } from "@maple/library";
import type { Prisma, PrismaClient } from "@maple/prisma";
import {
  AutomationConfigSchema,
  AutomationInstanceStatusSchema,
  validateAutomationConfig,
  type ActionRegistry,
  type AutomationConfig,
  type AutomationDetail,
  type AutomationSummary,
  type FieldErrors,
  type SaveAutomationRequest,
  type SaveAutomationResponse,
} from "@maple/schema";
import { z } from "zod";
import { assertHolds, type Caller } from "../shared/caller.js";
import { ApiError } from "../shared/errors.js";

export type AutomationDeps = {
  prisma: PrismaClient;
  /** Create or replace the automation's schedule. */
  putSchedule(automationId: string, settings: ScheduleSettings): Promise<void>;
  /** Not an error when there is none. */
  deleteSchedule(automationId: string): Promise<void>;
  /** Ask for a run; resolves once it is accepted, not when it ends. */
  startRun(input: { automationId: string; manualRunId: string }): Promise<void>;
};

const latestVersion = { versions: { orderBy: { version: "desc" }, take: 1 } } satisfies Prisma.AutomationDefinitionInclude;
type DefinitionRow = Prisma.AutomationDefinitionGetPayload<{ include: typeof latestVersion }>;

function toDetail({ id, name, enabled, versions }: DefinitionRow): AutomationDetail {
  const { version, config } = versions[0]!;
  return { id, name, enabled, version, config: AutomationConfigSchema.parse(config) };
}

/** The automation, if it is in the caller's household; another household's looks the same as none. */
export async function findAutomation(prisma: PrismaClient, caller: Caller, id: string): Promise<AutomationDetail> {
  const row = z.uuid().safeParse(id).success
    ? await prisma.automationDefinition.findFirst({ where: { id, householdId: caller.householdId }, include: latestVersion })
    : null;
  if (!row?.versions.length) throw new ApiError("NOT_FOUND", "There is no such automation.");
  return toDetail(row);
}

/** Newest first. */
export async function listAutomations({ prisma }: Pick<AutomationDeps, "prisma">, caller: Caller): Promise<AutomationSummary[]> {
  const rows = await prisma.automationDefinition.findMany({
    where: { householdId: caller.householdId },
    include: { instances: { orderBy: { createdAt: "desc" }, take: 1, select: { status: true, createdAt: true } } },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
  });
  return rows.map(({ id, name, enabled, instances: [last] }) => ({
    id,
    name,
    enabled,
    lastRun: last ? { status: AutomationInstanceStatusSchema.parse(last.status), startedAt: last.createdAt.toISOString() } : null,
  }));
}

const onSchedule = ({ trigger }: AutomationConfig): boolean => trigger.eventType === scheduleFired.type;

/** Null when the automation doesn't run on a schedule. */
function scheduleOf(config: AutomationConfig): ScheduleSettings | null {
  return onSchedule(config) ? ScheduleSettingsSchema.parse(config.trigger) : null;
}

/**
 * Do `work` while nobody else can switch the automation: its schedule is on AWS, so the two must change together.
 * Ends before the API's Lambda does (15 s), which would leave the row locked; `schedulerClient` gives up sooner still.
 */
function whileLocked(prisma: PrismaClient, id: string, work: (tx: Prisma.TransactionClient) => Promise<void>): Promise<void> {
  return prisma.$transaction(
    async (tx) => {
      await tx.$queryRaw`select id from "AutomationDefinition" where id = ${id}::uuid for update`;
      await work(tx);
    },
    { timeout: 12_000 },
  );
}

/** The schedule first, so an automation never says it is on when nothing will start it. */
async function switchOn({ prisma, putSchedule }: AutomationDeps, { id, config }: AutomationDetail): Promise<void> {
  const schedule = scheduleOf(config);
  await whileLocked(prisma, id, async (tx) => {
    if (schedule) await putSchedule(id, schedule);
    // Already on: leave `enabledAt`, which decides which events it runs on.
    await tx.automationDefinition.updateMany({ where: { id, enabled: false }, data: { enabled: true, enabledAt: new Date() } });
  });
}

/**
 * The row first: the starter checks it, so a schedule left behind does nothing. Deleting it is tidying up, so a failure
 * is only logged. Someone may have switched it on again in between: then the schedule is theirs, and stays.
 */
async function switchOff({ prisma, deleteSchedule }: AutomationDeps, { id, config }: AutomationDetail): Promise<void> {
  await prisma.automationDefinition.update({ where: { id }, data: { enabled: false } });
  // Not its settings: an automation can be stopped even if they are no longer valid.
  if (!onSchedule(config)) return;
  await whileLocked(prisma, id, async (tx) => {
    if (await tx.automationDefinition.count({ where: { id, enabled: false } })) await deleteSchedule(id);
  }).catch((error: unknown) => console.error(`Schedule of automation ${id} was not deleted:`, error));
}

/** Refuse unless the caller holds the permission of every action. One no library has any more can't run, so it needs none. */
export function assertMayUse(caller: Caller, config: AutomationConfig, actions: ActionRegistry): void {
  assertHolds(caller, config.actions.flatMap(({ action }) => actions.get(action.type)?.permission ?? []));
}

export async function saveAutomation(deps: AutomationDeps, caller: Caller, input: SaveAutomationRequest): Promise<SaveAutomationResponse> {
  const result = validateAutomationConfig(input.config, registries);
  if (!result.ok) {
    const details: FieldErrors = result.issues.map((message) => ({ path: "config", message }));
    throw new ApiError("VALIDATION_ERROR", "The automation is not valid.", details);
  }
  assertMayUse(caller, result.config, registries.actions);

  const row = await deps.prisma.automationDefinition.create({
    data: {
      householdId: caller.householdId,
      name: input.name,
      createdById: caller.id,
      createdByMemberId: caller.id,
      versions: { create: { version: 1, config: result.config as Prisma.InputJsonObject } },
    },
    include: latestVersion,
  });
  const automation = toDetail(row);
  try {
    await switchOn(deps, automation);
    return { automation: { ...automation, enabled: true }, switchOnError: null };
  } catch (error) {
    console.error(`Automation ${automation.id} was saved but not switched on:`, error);
    return { automation, switchOnError: "Saved, but it couldn't be switched on. Try again in a moment." };
  }
}

export async function setEnabled(deps: AutomationDeps, caller: Caller, id: string, enabled: boolean): Promise<AutomationDetail> {
  const automation = await findAutomation(deps.prisma, caller, id);
  if (enabled) {
    assertMayUse(caller, automation.config, registries.actions);
    await switchOn(deps, automation).catch((cause: unknown) => {
      throw new ApiError("INTERNAL_ERROR", "It couldn't be switched on. Try again in a moment.", undefined, { cause });
    });
  } else {
    await switchOff(deps, automation);
  }
  return { ...automation, enabled };
}

/** Run it once, now, whether it is on or off. */
export async function runNow(deps: AutomationDeps, caller: Caller, id: string): Promise<void> {
  const automation = await findAutomation(deps.prisma, caller, id);
  if (!onSchedule(automation.config)) throw new ApiError("CONFLICT", "Only an automation that runs on a schedule can be run by hand.");
  assertMayUse(caller, automation.config, registries.actions);
  await deps.startRun({ automationId: automation.id, manualRunId: randomUUID() });
}
