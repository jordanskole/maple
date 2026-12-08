-- One instance per automation and event (not per version), owned by the run that
-- created it; errors get their own column; automations record when they were enabled.

-- AlterTable
ALTER TABLE "AutomationDefinition" ADD COLUMN "enabledAt" TIMESTAMP(3);

-- Automations already enabled count as enabled from now on.
UPDATE "AutomationDefinition" SET "enabledAt" = CURRENT_TIMESTAMP WHERE "enabled" = true;

-- AlterTable: add the new columns, fill them from existing rows, then require them.
ALTER TABLE "AutomationInstance" ADD COLUMN "definitionId" UUID,
ADD COLUMN "error" TEXT,
ADD COLUMN "runId" TEXT;

UPDATE "AutomationInstance" AS i
SET "definitionId" = v."definitionId", "runId" = i."executionName"
FROM "AutomationVersion" AS v
WHERE v."id" = i."versionId";

ALTER TABLE "AutomationInstance" ALTER COLUMN "definitionId" SET NOT NULL,
ALTER COLUMN "runId" SET NOT NULL;

-- Before this change an edited automation could run the same event again, one
-- row per version. Keep the oldest row for each automation and event.
DELETE FROM "AutomationInstance" AS i
USING "AutomationInstance" AS older
WHERE older."definitionId" = i."definitionId"
  AND older."triggerEventId" = i."triggerEventId"
  AND (older."createdAt", older."id") < (i."createdAt", i."id");

-- DropIndex
DROP INDEX "AutomationInstance_versionId_triggerEventId_key";

-- CreateIndex
CREATE UNIQUE INDEX "AutomationInstance_definitionId_triggerEventId_key" ON "AutomationInstance"("definitionId", "triggerEventId");

-- AddForeignKey
ALTER TABLE "AutomationInstance" ADD CONSTRAINT "AutomationInstance_definitionId_fkey" FOREIGN KEY ("definitionId") REFERENCES "AutomationDefinition"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
