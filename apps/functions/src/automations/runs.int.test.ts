import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { appendRunEvent, localFileStore } from "@maple/datasets";
import { createMember, createPrismaClient } from "@maple/prisma";
import { AutomationRunSchema, createRunEvent, RUN_STARTED } from "@maple/schema";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";
import { createApi } from "../shared/api.js";
import { testIdentityOf } from "../shared/test-identity.js";
import { RUNS_ROUTES } from "./runs-routes.js";
import { testHouseholds } from "./test-household.js";

describe.skipIf(!process.env.DATABASE_URL)("GET /v1/automations/:id/runs (local Postgres)", () => {
  const prisma = createPrismaClient();
  const households = testHouseholds(prisma);
  const runIds = [randomUUID(), randomUUID()];
  let dir: string;
  let home: Awaited<ReturnType<typeof households.create>>;
  let automationId: string;
  let get: (id: string, memberId: string) => Response | Promise<Response>;

  beforeAll(async () => {
    dir = await mkdtemp(path.join(tmpdir(), "runs-test-"));
    const store = localFileStore(dir);
    const app = createApi(RUNS_ROUTES, { prisma, store, identityOf: testIdentityOf });
    get = (id, memberId) => app.request(`/v1/automations/${id}/runs`, { headers: { "x-test-member": memberId } });
    home = await households.create();
    const config = { trigger: { eventType: "Core.Schedule.Fired" }, actions: [{ order: 0, action: { type: "wait", durationMs: 1 } }] };
    const automation = await prisma.automationDefinition.create({
      data: { householdId: home.id, name: "x", createdById: home.parentId, versions: { create: { version: 1, config } } },
      include: { versions: true },
    });
    automationId = automation.id;
    for (const [i, runId] of runIds.entries()) {
      const time = `2026-12-1${i}T14:00:00.000Z`;
      await prisma.automationInstance.create({
        data: { id: runId, definitionId: automationId, versionId: automation.versions[0]!.id, householdId: home.id, triggerEventId: runId, snapshot: {}, status: "running", executionName: runId, runId },
      });
      const data = { name: "x", version: 1, config, eventId: runId, eventSource: "/s", eventType: "Core.Schedule.Fired", eventData: {} };
      await appendRunEvent(store, createRunEvent({ householdId: home.id, automationId, runId }, 0, time, RUN_STARTED, data), time);
    }
  });
  afterAll(async () => {
    await households.cleanUp();
    await prisma.$disconnect();
    await rm(dir, { recursive: true });
  });

  it("returns the runs, newest first, to anyone who can read automations", async () => {
    const role = await prisma.role.create({ data: { householdId: home.id, name: "reader", permissions: ["read:automation@household"] } });
    const reader = (await createMember(prisma, { householdId: home.id, displayName: "Reader", roleIds: [role.id] })).id;
    const res = await get(automationId, reader);
    expect(res.status).toBe(200);
    const runs = z.array(AutomationRunSchema).parse(await res.json());
    expect(runs.map((run) => [run.id, run.status, run.actions[0]!.status])).toEqual([
      [runIds[1], "running", "running"],
      [runIds[0], "running", "running"],
    ]);
  });

  it("still shows every run when one has a status this version doesn't know", async () => {
    await prisma.automationInstance.update({ where: { id: runIds[0] }, data: { status: "paused" } });
    const res = await get(automationId, home.parentId);
    expect(res.status).toBe(200);
    expect(z.array(AutomationRunSchema).parse(await res.json()).map((run) => run.id)).toEqual([runIds[1], runIds[0]]);
  });

  it("shows a run as running while its last records are still being written", async () => {
    const statusOf = async () => z.array(AutomationRunSchema).parse(await (await get(automationId, home.parentId)).json()).find((run) => run.id === runIds[1])!.status;
    await prisma.automationInstance.update({ where: { id: runIds[1] }, data: { status: "done" } });
    expect(await statusOf()).toBe("running");
    // They never came: the instance is right.
    await prisma.automationInstance.update({ where: { id: runIds[1] }, data: { updatedAt: new Date(Date.now() - 60_000) } });
    expect(await statusOf()).toBe("done");
  });

  it("takes a run's status only from this automation's own instances", async () => {
    const other = await prisma.automationDefinition.create({
      data: { householdId: home.id, name: "other", createdById: home.parentId, versions: { create: { version: 1, config: {} } } },
      include: { versions: true },
    });
    const runId = randomUUID();
    await prisma.automationInstance.create({
      data: { id: runId, definitionId: other.id, versionId: other.versions[0]!.id, householdId: home.id, triggerEventId: runId, snapshot: {}, status: "done", executionName: runId, runId },
    });
    const time = "2026-12-13T14:00:00.000Z";
    const data = { name: "x", version: 1, config: {}, eventId: runId, eventSource: "/s", eventType: "Core.Schedule.Fired", eventData: {} };
    await appendRunEvent(localFileStore(dir), createRunEvent({ householdId: home.id, automationId, runId }, 0, time, RUN_STARTED, data), time);
    const runs = z.array(AutomationRunSchema).parse(await (await get(automationId, home.parentId)).json());
    expect(runs.find((run) => run.id === runId)?.status).toBe("failed");
  });

  it("leaves out a record whose run id isn't one, and still shows the rest", async () => {
    const time = "2026-12-14T14:00:00.000Z";
    const data = { name: "x", version: 1, config: {}, eventId: "e", eventSource: "/s", eventType: "Core.Schedule.Fired", eventData: {} };
    await appendRunEvent(localFileStore(dir), createRunEvent({ householdId: home.id, automationId, runId: "not-a-uuid" }, 0, time, RUN_STARTED, data), time);
    const res = await get(automationId, home.parentId);
    expect(res.status).toBe(200);
    expect(z.array(AutomationRunSchema).parse(await res.json()).map((run) => run.id)).toEqual(expect.arrayContaining(runIds));
  });

  it("is 403 for a kid, and 404 for another household or a malformed id", async () => {
    const other = await households.create();
    expect((await get(automationId, home.kidId)).status).toBe(403);
    expect((await get(automationId, other.parentId)).status).toBe(404);
    expect((await get("..%2F..", home.parentId)).status).toBe(404);
  });
});
