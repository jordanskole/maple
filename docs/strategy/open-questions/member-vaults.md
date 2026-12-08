---
status: open
owner: architect
opened: 2026-12-07
---
# Does each family member get their own vault, and what is it on AWS?

**Why it matters:** Jordan floated core storage as a vault per family member, with parents able to access the kids' vaults, and asked what the AWS equivalent of Azure Key Vault is. It would be the boundary that keeps one person's credentials and records from another's agent.

**Options so far:**
- Chief-of-staff's first answer, unverified: Azure Key Vault maps to two AWS services, Secrets Manager (secrets) and KMS (encryption keys). A per-member vault could be a per-member key plus a per-member namespace of secrets, with the parent access written into the access policy. Both are charged per item, which matters against $50 a month.
- A vault holding only connector credentials and tokens, with personal records in the core data store under per-member scopes.
- A vault holding records too.

**To settle:** what goes in a vault; how parent-over-kid access is expressed; cost per member; how it relates to `identity.md` and `data-store.md`.

**Architect's recommendation (2026-12-07, `docs/architecture/adr/0004-member-vaults-and-core-store.md`; not decided):** Azure Key Vault maps to Secrets Manager or Parameter Store (secrets), KMS (keys) and Certificate Manager (certificates). A vault per member is the right shape for credentials only: a per-member path in Parameter Store, at no cost. Parent access to a kid's vault is a permission in the app, not AWS policy. Records go in the core store under scopes. Per-member encryption keys deferred.

**Status:** awaiting Jordan.
