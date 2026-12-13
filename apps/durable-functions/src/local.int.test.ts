import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { latestRunEvents, localFileStore } from "@maple/datasets";
import { createPrismaClient, upsertMember } from "@maple/prisma";
import { PLACEHOLDER_HOUSEHOLD, PLACEHOLDER_MEMBERS } from "@maple/schema";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createLocalStarter } from "./local.js";

describe.skipIf(!process.env.DATABASE_URL)("createLocalStarter (local Postgres)", () => {
  const prisma = createPrismaClient();
  const householdId = PLACEHOLDER_HOUSEHOLD.id;
  let dir: string;
  // Chosen here, not read back: Prisma takes an undefined id as "any", so a failed setup would have afterAll delete every row.
  const definitionId = randomUUID();

  beforeAll(async () => {
    dir = await mkdtemp(path.join(tmpdir(), "local-starter-test-"));
    const parent = PLACEHOLDER_MEMBERS.find((member) => member.starterRole === "parent")!;
    await upsertMember(prisma, parent);
    const config = {
      trigger: { eventType: "Core.Schedule.Fired", time: "08:00", days: ["mon"], timeZone: "America/Chicago" },
      actions: [{ order: 0, action: { type: "wait", durationMs: 3_600_000 } }],
    };
    await prisma.automationDefinition.create({
      data: { id: definitionId, householdId, name: "local starter", createdById: parent.id, versions: { create: [{ version: 1, config }] } },
    });
  });

  afterAll(async () => {
    await prisma.automationInstance.deleteMany({ where: { definitionId } });
    await prisma.automationVersion.deleteMany({ where: { definitionId } });
    await prisma.automationDefinition.deleteMany({ where: { id: definitionId } });
    await prisma.$disconnect();
    await rm(dir, { recursive: true });
  });

  it("runs an automation by hand to the end, and records it", async () => {
    const store = localFileStore(dir);
    await createLocalStarter({ prisma, store })({ automationId: definitionId, manualRunId: "01a252f3-3502-7000-8000-0000000000a2" });
    expect(await prisma.automationInstance.findMany({ where: { definitionId } })).toMatchObject([{ status: "done" }]);
    const events = await latestRunEvents(store, { householdId, automationId: definitionId, limit: 10 });
    expect(events.map((event) => event.type)).toEqual(["Automation.Run.Started", "Automation.Action.Finished", "Automation.Run.Finished"]);
  });
});
