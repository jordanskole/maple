-- Where a runner process last stopped reading.
-- CreateTable
CREATE TABLE "RunnerCursor" (
    "name" TEXT NOT NULL,
    "position" TIMESTAMP(3) NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RunnerCursor_pkey" PRIMARY KEY ("name")
);

