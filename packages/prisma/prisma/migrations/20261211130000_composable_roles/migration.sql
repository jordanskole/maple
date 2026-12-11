-- Hand-written so the previous release keeps working on this schema (the Deploy
-- workflow migrates before it deploys the stacks, and a failed stack deploy
-- leaves the previous release running). The previous release only reads
-- "Member"."role" (it selects the column; it never filters or writes by the
-- enum's name), so:
-- - The enum is renamed, not dropped; the column keeps its values. (A table
--   named "Role" needs the enum's name out of the way.)
-- - "Member"."role" becomes nullable: the previous release never inserts
--   members from deployed code (only CLI scripts from a checkout do), and it
--   reads existing rows, which all keep their value. New code writes no role.
-- - "Member"."removedAt", "Role" and "MemberRole" are new; nothing old reads them.
-- - Every existing member gets the role row matching their old role, so access
--   is the same before and after. Drop "Member"."role" and "LegacyRole" in the
--   next release.
-- The permission lists below are the starter roles in @maple/schema as of this
-- migration, copied as literals: a migration must not change when code does.

-- Free the enum's name for the table
ALTER TYPE "Role" RENAME TO "LegacyRole";

-- CreateTable
CREATE TABLE "Role" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "householdId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "permissions" TEXT[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Role_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MemberRole" (
    "memberId" UUID NOT NULL,
    "roleId" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MemberRole_pkey" PRIMARY KEY ("memberId","roleId")
);

-- CreateIndex
CREATE UNIQUE INDEX "Role_householdId_name_key" ON "Role"("householdId", "name");

-- AddForeignKey
ALTER TABLE "Role" ADD CONSTRAINT "Role_householdId_fkey" FOREIGN KEY ("householdId") REFERENCES "Household"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MemberRole" ADD CONSTRAINT "MemberRole_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "Member"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MemberRole" ADD CONSTRAINT "MemberRole_roleId_fkey" FOREIGN KEY ("roleId") REFERENCES "Role"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AlterTable
ALTER TABLE "Member" ALTER COLUMN "role" DROP NOT NULL;
ALTER TABLE "Member" ADD COLUMN "removedAt" TIMESTAMP(3);

-- Both starter roles in every household
INSERT INTO "Role" ("householdId", "name", "permissions")
SELECT "id", 'parent', ARRAY['create:message@self', 'read:automation@household', 'create:automation@household', 'read:member@household', 'create:member@household', 'update:member@household', 'remove:member@household', 'assign:role@household']::TEXT[] FROM "Household";
INSERT INTO "Role" ("householdId", "name", "permissions")
SELECT "id", 'kid', ARRAY['create:message@self']::TEXT[] FROM "Household";

-- Each member holds the role matching their old one
INSERT INTO "MemberRole" ("memberId", "roleId")
SELECT m."id", r."id"
FROM "Member" m
JOIN "Role" r ON r."householdId" = m."householdId" AND r."name" = m."role"::text;
