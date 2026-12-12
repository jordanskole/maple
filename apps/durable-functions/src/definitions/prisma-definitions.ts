import type { PrismaClient } from "@maple/prisma";
import type { StartableAutomation } from "../starter.js";
import type { HouseholdAutomation } from "../timer-client.js";

/**
 * Every enabled automation with its highest version (Prior Art's "latest version"
 * rule). An automation with no enabledAt is left out: without it, any old event could fire it.
 */
export async function loadEnabledDefinitions(prisma: PrismaClient): Promise<HouseholdAutomation[]> {
  const definitions = await prisma.automationDefinition.findMany({
    where: { enabled: true, enabledAt: { not: null } },
    include: { versions: { orderBy: { version: "desc" }, take: 1 } },
    orderBy: { createdAt: "asc" },
  });
  return definitions.flatMap((definition) => {
    const latest = definition.versions[0];
    if (!latest) return [];
    return [
      {
        householdId: definition.householdId,
        id: definition.id,
        name: definition.name,
        enabledAt: definition.enabledAt!.toISOString(),
        version: { id: latest.id, version: latest.version, config: latest.config },
      },
    ];
  });
}

/** One automation with its highest version, on or off; null if there is none. */
export async function loadAutomation(prisma: PrismaClient, id: string): Promise<StartableAutomation | null> {
  const definition = await prisma.automationDefinition.findUnique({
    where: { id },
    include: { versions: { orderBy: { version: "desc" }, take: 1 } },
  });
  const latest = definition?.versions[0];
  if (!definition || !latest) return null;
  return {
    householdId: definition.householdId,
    id: definition.id,
    name: definition.name,
    enabled: definition.enabled,
    version: { id: latest.id, version: latest.version, config: latest.config },
  };
}
