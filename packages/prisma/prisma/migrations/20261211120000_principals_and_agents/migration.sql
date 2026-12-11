-- Hand-edited from Prisma's generated diff so existing members and automations
-- survive: every Member gets a Principal row with the same id before the
-- Member -> Principal foreign key, and createdByMemberId is renamed rather than
-- dropped and re-added.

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

-- AlterTable: automations are created by a principal, not only a member
ALTER TABLE "AutomationDefinition" DROP CONSTRAINT "AutomationDefinition_createdByMemberId_fkey";
ALTER TABLE "AutomationDefinition" RENAME COLUMN "createdByMemberId" TO "createdById";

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
