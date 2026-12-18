-- On its own: Postgres can't use a new enum value in the transaction that adds
-- it, and the next migration's backfill uses this one.

-- AlterEnum
ALTER TYPE "PrincipalKind" ADD VALUE 'automation';
