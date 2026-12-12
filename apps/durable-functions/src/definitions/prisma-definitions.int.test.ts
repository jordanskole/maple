import { createPrismaClient, upsertMember } from "@maple/prisma";
import { PLACEHOLDER_HOUSEHOLD, PLACEHOLDER_MEMBERS } from "@maple/schema";
import { afterAll, describe, expect, it } from "vitest";
import { loadEnabledDefinitions } from "./prisma-definitions.js";

describe.skipIf(!process.env.DATABASE_URL)("loadEnabledDefinitions (local Postgres)", () => {
  const prisma = createPrismaClient();
  const ids: string[] = [];

  afterAll(async () => {
    await prisma.automationVersion.deleteMany({ where: { definitionId: { in: ids } } });
    await prisma.automationDefinition.deleteMany({ where: { id: { in: ids } } });
    await prisma.$disconnect();
  });

  it("returns enabled automations with their highest version only, and leaves out any with no enabledAt", async () => {
    const parent = PLACEHOLDER_MEMBERS.find((member) => member.starterRole === "parent")!;
    await upsertMember(prisma, parent);
    const base = { householdId: PLACEHOLDER_HOUSEHOLD.id, createdById: parent.id, createdByMemberId: parent.id };
    const enabled = await prisma.automationDefinition.create({
      data: { ...base, name: "enabled", enabled: true, enabledAt: new Date("2026-12-08T10:00:00Z"), versions: { create: [{ version: 1, config: { v: 1 } }, { version: 2, config: { v: 2 } }] } },
      include: { versions: true },
    });
    const disabled = await prisma.automationDefinition.create({
      data: { ...base, name: "disabled", enabled: false, versions: { create: [{ version: 1, config: {} }] } },
    });
    const noEnabledAt = await prisma.automationDefinition.create({
      data: { ...base, name: "no enabledAt", enabled: true, versions: { create: [{ version: 1, config: {} }] } },
    });
    ids.push(enabled.id, disabled.id, noEnabledAt.id);

    const definitions = (await loadEnabledDefinitions(prisma)).filter((d) => ids.includes(d.id));
    expect(definitions).toEqual([
      {
        householdId: PLACEHOLDER_HOUSEHOLD.id,
        id: enabled.id,
        name: "enabled",
        enabledAt: "2026-12-08T10:00:00.000Z",
        version: { id: enabled.versions.find((v) => v.version === 2)!.id, version: 2, config: { v: 2 } },
      },
    ]);
  });
});
