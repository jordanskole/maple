-- Only adds, so the previous release keeps working on this schema (the Deploy
-- workflow migrates before it deploys the stacks, and a failed stack deploy
-- leaves the previous release running): nothing old reads the appointment
-- tables, "Household"."timeZone" is a new nullable column, and the previous
-- release ignores permissions it does not know.
-- Existing households keep a null time zone until someone says which: a
-- default would put a calendar in the wrong zone without telling anyone.
-- Roles named parent gain the two calendar permissions, as STARTER_ROLES gives
-- a new household's parents. A role under another name gets nothing; nothing
-- can rename or add a role yet, so every household still has one named parent.

-- CreateEnum
CREATE TYPE "AppointmentStatus" AS ENUM ('confirmed', 'tentative', 'cancelled');

-- AlterTable
ALTER TABLE "Household" ADD COLUMN     "timeZone" TEXT;

-- CreateTable
CREATE TABLE "Appointment" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "householdId" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Appointment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AppointmentVersion" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "appointmentId" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "location" TEXT,
    "url" TEXT,
    "status" "AppointmentStatus" NOT NULL,
    "timing" JSONB NOT NULL,
    "startDate" DATE NOT NULL,
    "endDate" DATE NOT NULL,
    "extensions" JSONB NOT NULL,
    "createdById" UUID NOT NULL,
    "changeNote" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AppointmentVersion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AppointmentVersionMember" (
    "versionId" UUID NOT NULL,
    "memberId" UUID NOT NULL,

    CONSTRAINT "AppointmentVersionMember_pkey" PRIMARY KEY ("versionId","memberId")
);

-- CreateIndex
CREATE INDEX "Appointment_householdId_idx" ON "Appointment"("householdId");

-- CreateIndex
CREATE INDEX "AppointmentVersion_startDate_endDate_idx" ON "AppointmentVersion"("startDate", "endDate");

-- CreateIndex
CREATE UNIQUE INDEX "AppointmentVersion_appointmentId_version_key" ON "AppointmentVersion"("appointmentId", "version");

-- CreateIndex
CREATE INDEX "AppointmentVersionMember_memberId_idx" ON "AppointmentVersionMember"("memberId");

-- AddForeignKey
ALTER TABLE "Appointment" ADD CONSTRAINT "Appointment_householdId_fkey" FOREIGN KEY ("householdId") REFERENCES "Household"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AppointmentVersion" ADD CONSTRAINT "AppointmentVersion_appointmentId_fkey" FOREIGN KEY ("appointmentId") REFERENCES "Appointment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AppointmentVersion" ADD CONSTRAINT "AppointmentVersion_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "Principal"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AppointmentVersionMember" ADD CONSTRAINT "AppointmentVersionMember_versionId_fkey" FOREIGN KEY ("versionId") REFERENCES "AppointmentVersion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AppointmentVersionMember" ADD CONSTRAINT "AppointmentVersionMember_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "Member"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Parents in existing households get the calendar. New households get it from
-- STARTER_ROLES. A permission the role already holds is not added twice.
UPDATE "Role" SET "permissions" = COALESCE("permissions", ARRAY[]::TEXT[]) || ARRAY(
  SELECT p FROM unnest(ARRAY['read:calendar@household', 'update:calendar@household']) AS p
  WHERE NOT p = ANY(COALESCE("permissions", ARRAY[]::TEXT[])))
WHERE "name" = 'parent';
