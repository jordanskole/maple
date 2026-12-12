-- Only adds tables and rows, so the previous release keeps working on this
-- schema (the Deploy workflow migrates before it deploys the stacks, and a
-- failed stack deploy leaves the previous release running): nothing old reads
-- "Room" or "RoomMember", and no existing table or column changes.
-- Every household, one with nobody in it included, gets a public room named
-- Family, and every current person and every agent joins it. "Current" is a
-- member whose "removedAt" is not set, the same test the code uses; agents
-- have no removed state. A household added later gets its room from
-- ensureFamilyRoom, and a person added later presses Join.

-- CreateEnum
CREATE TYPE "RoomVisibility" AS ENUM ('public', 'private');

-- CreateTable
CREATE TABLE "Room" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "householdId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "visibility" "RoomVisibility" NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Room_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RoomMember" (
    "roomId" UUID NOT NULL,
    "principalId" UUID NOT NULL,
    "lastReadAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RoomMember_pkey" PRIMARY KEY ("roomId","principalId")
);

-- CreateIndex
CREATE INDEX "RoomMember_principalId_idx" ON "RoomMember"("principalId");

-- AddForeignKey
ALTER TABLE "Room" ADD CONSTRAINT "Room_householdId_fkey" FOREIGN KEY ("householdId") REFERENCES "Household"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RoomMember" ADD CONSTRAINT "RoomMember_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "Room"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RoomMember" ADD CONSTRAINT "RoomMember_principalId_fkey" FOREIGN KEY ("principalId") REFERENCES "Principal"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Family room for every household. "Room" is new, so none exists yet.
INSERT INTO "Room" ("householdId", "name", "visibility")
SELECT "id", 'Family', 'public' FROM "Household";

-- Current people and every agent join their household's Family room.
INSERT INTO "RoomMember" ("roomId", "principalId")
SELECT r."id", p."id"
FROM "Room" r
JOIN "Principal" p ON p."householdId" = r."householdId"
LEFT JOIN "Member" m ON m."id" = p."id"
WHERE p."kind" = 'agent' OR (p."kind" = 'member' AND m."removedAt" IS NULL);
