-- Connected apps (connected apps spec): a parent registers an app, and each person allows it
-- for themselves. This only adds tables and a nullable column, so the previous release keeps
-- working. The client secret is never stored.

-- AlterTable
ALTER TABLE "AppointmentVersion" ADD COLUMN     "appId" UUID;

-- CreateTable
CREATE TABLE "App" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "householdId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "redirectUrls" TEXT[],
    "scopes" TEXT[],
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "removedAt" TIMESTAMP(3),

    CONSTRAINT "App_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AppGrant" (
    "appId" UUID NOT NULL,
    "memberId" UUID NOT NULL,
    "scopes" TEXT[],
    "grantedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastUsedAt" TIMESTAMP(3),

    CONSTRAINT "AppGrant_pkey" PRIMARY KEY ("appId","memberId")
);

-- CreateIndex
CREATE UNIQUE INDEX "App_clientId_key" ON "App"("clientId");

-- CreateIndex
CREATE INDEX "App_householdId_idx" ON "App"("householdId");

-- CreateIndex
CREATE INDEX "AppGrant_memberId_idx" ON "AppGrant"("memberId");

-- AddForeignKey
ALTER TABLE "AppointmentVersion" ADD CONSTRAINT "AppointmentVersion_appId_fkey" FOREIGN KEY ("appId") REFERENCES "App"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "App" ADD CONSTRAINT "App_householdId_fkey" FOREIGN KEY ("householdId") REFERENCES "Household"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "App" ADD CONSTRAINT "App_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "Principal"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AppGrant" ADD CONSTRAINT "AppGrant_appId_fkey" FOREIGN KEY ("appId") REFERENCES "App"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AppGrant" ADD CONSTRAINT "AppGrant_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "Member"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Parents in existing households may see, register and remove apps. New households get them from
-- STARTER_ROLES. Roles are matched by name only because these are the starter roles; a permission
-- the role already holds is not added twice.
UPDATE "Role" SET "permissions" = COALESCE("permissions", ARRAY[]::TEXT[]) || ARRAY(
  SELECT p FROM unnest(ARRAY['read:app@household', 'create:app@household', 'remove:app@household']) AS p
  WHERE NOT p = ANY(COALESCE("permissions", ARRAY[]::TEXT[])))
WHERE "name" = 'parent';
