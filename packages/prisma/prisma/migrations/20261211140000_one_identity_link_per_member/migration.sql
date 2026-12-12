-- One sign-in per member and provider. Setting up a sign-in checks for a link and creates it several user pool calls
-- later, so two set-ups at once could both pass the check and give one person two working accounts. A password reset
-- or a removal then reaches only one of them, and the other still signs in.
--
-- This fails, changing nothing, if a member already has two links for one provider. It deletes and changes no rows,
-- because only a person can tell which account is the real one. To resolve it: find the duplicates with
--   SELECT "provider", "memberId", count(*) FROM "IdentityLink" GROUP BY 1, 2 HAVING count(*) > 1;
-- disable the account to drop in the user pool and delete its link, then mark this migration rolled back
-- (prisma migrate resolve --rolled-back 20261211140000_one_identity_link_per_member) and deploy again.
--
-- The previous release keeps working: it creates links only from the add-member script, one per member.
-- No other index becomes redundant: ("provider", "providerUserId") guards the other direction.

-- CreateIndex
CREATE UNIQUE INDEX "IdentityLink_provider_memberId_key" ON "IdentityLink"("provider", "memberId");
