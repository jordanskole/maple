# Agents

- Agents are data: a definition (`AgentSchema`) plus immutable versions that hold behaviour; see `docs/superpowers/specs/2026-12-11-agents-design.md`.
- Owners: an agent has one or more owners, each a member or another agent; no cycles; every chain of owners ends at a person.
- `@owner` reaches the agent's direct owners' things only, not the whole chain; `read:mail@owner` works only for an agent with exactly one owner, and that owner must be a member: an agent owned by both parents would carry one parent's mail to the other, so an agent with several owners gets no mail through it (the check is written when agents get mail tools).
- Granting: an agent can hold more than its owners, but nobody grants a permission they don't hold (`canGrant`); an agent cannot grant beyond what it holds.
- Copy rule: `permissionsForNewAgent` copies the creator's permissions (not the union of owners), turning `…@self` into `…@owner`, except `create:message@self`, which stays.
- Two gates: **creating** an agent is gated by the copy rule, `canCreateWith(creatorPermissions, requested)` (every requested permission within `permissionsForNewAgent(creatorPermissions)`); a later **edit that adds** a permission is gated by `canGrant` on the editor. Never use `canGrant` on create: `@owner` ranks above `@self`, so it would reject every copied agent.
- Granting gate (not built yet): `upsertAgent` in `@maple/prisma` writes permissions without a granter check, which is fine for the seed only. Before any non-seed create/edit path exists it must take the creator or editor and apply the two gates above.
- Grantors (not built yet): `Agent.permissions` does not record who granted each permission. When the granter check lands, each granted permission records its grantor (a `grantedById` on the planned `Grant` table, or per-permission rows), and revoking a permission removes everything granted downstream from it.
