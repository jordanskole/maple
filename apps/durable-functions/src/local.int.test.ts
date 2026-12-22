import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { syncRooms } from "@maple/chat";
import { latestRunEvents, localFileStore } from "@maple/datasets";
import { fileSecretStore } from "@maple/gmail";
import { createAutomation, createPrismaClient, upsertMember } from "@maple/prisma";
import { foldChatEvents, PLACEHOLDER_HOUSEHOLD, PLACEHOLDER_MEMBERS } from "@maple/schema";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createLocalStarter } from "./local.js";

describe.skipIf(!process.env.DATABASE_URL)("createLocalStarter (local Postgres)", () => {
  const prisma = createPrismaClient();
  const householdId = PLACEHOLDER_HOUSEHOLD.id;
  let dir: string;
  // Chosen here, not read back: Prisma takes an undefined id as "any", so a failed setup would have afterAll delete every row.
  const definitionId = randomUUID();
  /** No Google client: these automations read no mail. */
  const noMail = () => ({ secrets: fileSecretStore(path.join(dir, "secrets")), google: async () => null });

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
    await createLocalStarter({ prisma, store, ...noMail() })({ automationId: definitionId, manualRunId: "01a252f3-3502-7000-8000-0000000000a2" });
    expect(await prisma.automationInstance.findMany({ where: { definitionId } })).toMatchObject([{ status: "done" }]);
    const events = await latestRunEvents(store, { householdId, automationId: definitionId, limit: 10 });
    expect(events.map((event) => event.type)).toEqual(["Automation.Run.Started", "Automation.Action.Finished", "Automation.Run.Finished"]);
  });

  describe("an automation that posts", () => {
    const parent = PLACEHOLDER_MEMBERS.find((member) => member.starterRole === "parent")!;
    const ids = { definition: randomUUID(), version: randomUUID() };
    const roomId = randomUUID();
    let principalId: string;

    beforeAll(async () => {
      await prisma.room.create({
        data: { id: roomId, householdId, name: "Local starter", visibility: "private", members: { create: [{ principalId: parent.id }] } },
      });
      const config = {
        trigger: { eventType: "Core.Schedule.Fired", time: "08:00", days: ["mon"], timeZone: "America/Chicago" },
        actions: [{ order: 0, action: { type: "postMessage", room: roomId, text: "Good morning" } }],
      };
      const automation = await createAutomation(prisma, { householdId, name: "local post", createdById: parent.id, config, roomIds: [roomId], ids });
      principalId = automation.principalId;
    });

    afterAll(async () => {
      await prisma.automationInstance.deleteMany({ where: { definitionId: ids.definition } });
      await prisma.automationVersion.deleteMany({ where: { definitionId: ids.definition } });
      await prisma.automationDefinition.deleteMany({ where: { id: ids.definition } });
      await prisma.room.deleteMany({ where: { id: roomId } });
      // `in`, so a failed setup deletes nothing.
      await prisma.principal.deleteMany({ where: { id: { in: principalId ? [principalId] : [] } } });
    });

    it("shows its message in the room", async () => {
      const store = localFileStore(dir);
      await createLocalStarter({ prisma, store, ...noMail() })({ automationId: ids.definition, manualRunId: "01a252f3-3502-7000-8000-0000000000a3" });

      const { rooms } = await syncRooms({ prisma, store }, { id: parent.id, kind: "member", householdId }, {});
      const room = rooms.find(({ id }) => id === roomId)!;
      expect(foldChatEvents(room.page!.events)).toMatchObject([{ authorId: principalId, body: "Good morning" }]);
    });

    it("records in plain words that it can't post in a room it was taken out of", async () => {
      await prisma.roomMember.deleteMany({ where: { roomId, principalId } });
      const store = localFileStore(dir);
      await createLocalStarter({ prisma, store, ...noMail() })({ automationId: ids.definition, manualRunId: "01a252f3-3502-7000-8000-0000000000a4" });

      const events = await latestRunEvents(store, { householdId, automationId: ids.definition, limit: 1 });
      const refused = "This automation can't post in that room";
      expect(events.slice(1)).toMatchObject([{ data: { error: refused } }, { data: { error: `Action 0 (postMessage) failed: ${refused}` } }]);
    });
  });
});
