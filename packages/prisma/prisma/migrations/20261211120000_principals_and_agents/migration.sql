-- Hand-edited from Prisma's generated diff so existing members and automations
-- survive and the previous release keeps working on this schema (the Deploy
-- workflow migrates before it deploys the stacks, and a failed stack deploy
-- leaves the previous release running):
-- - Every Member gets a Principal row with the same id before the
--   Member -> Principal foreign key.
-- - AutomationDefinition.createdById is added and backfilled; the legacy
--   createdByMemberId stays (nullable, still referencing Member) for one release
--   so the previous runner, which selects it, still reads it. Drop it in the
--   next release. The previous release never inserts automations from
--   deployed code (only its seed script does), so createdById can be NOT NULL.
-- - Member.id loses its default. In the previous release only CLI scripts run
--   from a checkout (the seeds, packages/identity's add-member) create members;
--   the deployed runner and sign-in trigger never do. After this migration,
--   create members with the current checkout (createMember/upsertMember).

-- CreateEnum
CREATE TYPE "PrincipalKind" AS ENUM ('member', 'agent');

-- CreateTable
CREATE TABLE "Principal" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "kind" "PrincipalKind" NOT NULL,
    "householdId" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Principal_pkey" PRIMARY KEY ("id")
);

-- Backfill: one principal per existing member, sharing its id
INSERT INTO "Principal" ("id", "kind", "householdId", "createdAt")
SELECT "id", 'member', "householdId", "createdAt" FROM "Member";

-- AlterTable: a member's id now comes from its principal
ALTER TABLE "Member" ALTER COLUMN "id" DROP DEFAULT;

-- AlterTable: automations are created by a principal, not only a member.
-- createdByMemberId is kept (nullable, same foreign key) for one release.
ALTER TABLE "AutomationDefinition" ADD COLUMN "createdById" UUID;
UPDATE "AutomationDefinition" SET "createdById" = "createdByMemberId";
ALTER TABLE "AutomationDefinition" ALTER COLUMN "createdById" SET NOT NULL;
ALTER TABLE "AutomationDefinition" ALTER COLUMN "createdByMemberId" DROP NOT NULL;

-- CreateTable
CREATE TABLE "Agent" (
    "id" UUID NOT NULL,
    "householdId" UUID NOT NULL,
    "handle" TEXT NOT NULL,
    "displayName" TEXT NOT NULL,
    "permissions" TEXT[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Agent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AgentOwner" (
    "agentId" UUID NOT NULL,
    "ownerId" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AgentOwner_pkey" PRIMARY KEY ("agentId","ownerId")
);

-- CreateTable
CREATE TABLE "AgentVersion" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "agentId" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "config" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AgentVersion_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Agent_householdId_handle_key" ON "Agent"("householdId", "handle");

-- CreateIndex
CREATE UNIQUE INDEX "AgentVersion_agentId_version_key" ON "AgentVersion"("agentId", "version");

-- AddForeignKey
ALTER TABLE "Principal" ADD CONSTRAINT "Principal_householdId_fkey" FOREIGN KEY ("householdId") REFERENCES "Household"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Member" ADD CONSTRAINT "Member_id_fkey" FOREIGN KEY ("id") REFERENCES "Principal"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Agent" ADD CONSTRAINT "Agent_id_fkey" FOREIGN KEY ("id") REFERENCES "Principal"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Agent" ADD CONSTRAINT "Agent_householdId_fkey" FOREIGN KEY ("householdId") REFERENCES "Household"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AgentOwner" ADD CONSTRAINT "AgentOwner_agentId_fkey" FOREIGN KEY ("agentId") REFERENCES "Agent"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AgentOwner" ADD CONSTRAINT "AgentOwner_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "Principal"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AgentVersion" ADD CONSTRAINT "AgentVersion_agentId_fkey" FOREIGN KEY ("agentId") REFERENCES "Agent"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AutomationDefinition" ADD CONSTRAINT "AutomationDefinition_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "Principal"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
