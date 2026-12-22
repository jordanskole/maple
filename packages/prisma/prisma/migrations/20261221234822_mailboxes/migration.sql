-- CreateTable
CREATE TABLE "Mailbox" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "memberId" UUID NOT NULL,
    "provider" TEXT NOT NULL,
    "address" TEXT NOT NULL,
    "connectedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "needsReconnect" BOOLEAN NOT NULL DEFAULT false,
    "disconnectedAt" TIMESTAMP(3),

    CONSTRAINT "Mailbox_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MailboxConnectAttempt" (
    "stateHash" TEXT NOT NULL,
    "memberId" UUID NOT NULL,
    "codeVerifier" TEXT NOT NULL,
    "returnUrl" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MailboxConnectAttempt_pkey" PRIMARY KEY ("stateHash")
);

-- CreateIndex
CREATE INDEX "Mailbox_memberId_idx" ON "Mailbox"("memberId");

-- CreateIndex
CREATE UNIQUE INDEX "Mailbox_memberId_provider_address_key" ON "Mailbox"("memberId", "provider", "address");

-- CreateIndex
CREATE INDEX "MailboxConnectAttempt_memberId_idx" ON "MailboxConnectAttempt"("memberId");

-- AddForeignKey
ALTER TABLE "Mailbox" ADD CONSTRAINT "Mailbox_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "Member"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MailboxConnectAttempt" ADD CONSTRAINT "MailboxConnectAttempt_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "Member"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Gmail: parents in existing households may connect their own mailbox. New households get
-- read:mail@self from STARTER_ROLES. Roles are matched by name only because these are the
-- starter roles; a permission the role already holds is not added twice. read:mail@owner is
-- for agents and no starter role holds it. The migration only adds, so the previous release
-- keeps working.
UPDATE "Role" SET "permissions" = COALESCE("permissions", ARRAY[]::TEXT[]) || ARRAY(
  SELECT p FROM unnest(ARRAY['read:mail@self']) AS p
  WHERE NOT p = ANY(COALESCE("permissions", ARRAY[]::TEXT[])))
WHERE "name" = 'parent';
