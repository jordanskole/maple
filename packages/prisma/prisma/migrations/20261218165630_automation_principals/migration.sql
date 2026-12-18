-- An automation posts in chat as itself, so each gets a principal of its own,
-- and each version says who saved it. Hand-edited from Prisma's generated diff
-- to add the backfill.
-- Only adds nullable columns and rows, so the previous release keeps working on
-- this schema (the Deploy workflow migrates before it deploys the stacks, and a
-- failed stack deploy leaves the previous release running). That release doesn't
-- write either column, so an automation it creates after this has no principal.
-- "AutomationVersion"."createdById" isn't backfilled: null means the definition's.

-- AlterTable
ALTER TABLE "AutomationDefinition" ADD COLUMN     "principalId" UUID;

-- AlterTable
ALTER TABLE "AutomationVersion" ADD COLUMN     "createdById" UUID;

-- Backfill: a principal for every definition without one. The id is made on the
-- definition first, so each pairs with its own.
UPDATE "AutomationDefinition" SET "principalId" = uuidv7() WHERE "principalId" IS NULL;
INSERT INTO "Principal" ("id", "kind", "householdId", "createdAt")
SELECT "principalId", 'automation', "householdId", "createdAt" FROM "AutomationDefinition";

-- CreateIndex
CREATE UNIQUE INDEX "AutomationDefinition_principalId_key" ON "AutomationDefinition"("principalId");

-- AddForeignKey
ALTER TABLE "AutomationDefinition" ADD CONSTRAINT "AutomationDefinition_principalId_fkey" FOREIGN KEY ("principalId") REFERENCES "Principal"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AutomationVersion" ADD CONSTRAINT "AutomationVersion_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "Principal"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
