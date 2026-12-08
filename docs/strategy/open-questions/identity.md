---
status: open
owner: architect
opened: 2026-12-07
---
# What is the identity service?

**Why it matters:** Identity is a core control-plane service (decisions.md, 2026-12-07). It covers five family members (two parents; three kids aged 10, 8 and 5), plus agents and boxes as non-human identities. It decides who can see what (a kid's agent must not read a parent's mail; parents can see the kids' data), and the family chat depends on it.

**Options so far:**
- Amazon Cognito (fits "built on AWS").
- Auth0, as on Prior Art (not AWS; Jordan knows it well).
- Whatever the chosen chat platform provides, if it can be the source of identity.

**To weigh:** parent-over-kid access; scoped permissions in the style of Prior Art's `verb:resource@scope`; short-lived identities and allowlists for boxes and agents, as jarvis-net's broker did for devices; minimum-age terms for kid accounts; clone-and-deploy for another household.

**Architect's recommendation (2026-12-07, `docs/architecture/adr/0003-identity-and-permissions.md`; not decided):** Cognito for the five people, with parent-created accounts and our own stable member id so the provider can be swapped. Permissions as `verb:resource@scope` with scopes self, kids, household; household does not give one parent the other's mail. Boxes use IAM roles; agents are records with an owner and a subset of the owner's grants. Not Auth0 (breaks built-on-AWS and clone-and-deploy). Discord requires age 13 (verified), ruling it out for the kids; Slack's and Auth0's age terms not verified. Open for product: how a 5-year-old signs in.

**Status:** awaiting Jordan.
