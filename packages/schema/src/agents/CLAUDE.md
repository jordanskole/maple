# Agents

- Agents are data: a definition (`AgentSchema`) plus immutable versions that hold behaviour; see `docs/superpowers/specs/2026-12-11-agents-design.md`.
- Owners: an agent has one or more owner principals (`ownerIds`), and ownership, not the agent's own permissions, decides who may change it.
- Granting rule: an agent acts only with permissions granted to it explicitly, and never more than its owners hold; see the spec.
- Copy rule: a version is copied, never edited in place, so every past message can name the exact version that wrote it.
