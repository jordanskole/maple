---
status: open
owner: product
opened: 2026-12-08
---
# How does an agent get created and named ("hatching an agent")?

**Why it matters:** Agents are participants in the family chat, and the chat has to be fun enough that the kids use it. Jordan wants creating an agent to be an experience for the kids, not a config step. On Matrix an agent's account name is permanent once created (display names can change), so the naming scheme has to be settled before the first real agent account exists. The Matrix-on-Orin pass uses throwaway agent names for that reason.

**Options so far:** Unscoped. Jordan's phrase is "hatching an agent".

**To weigh:** who may hatch an agent (a kid alone, or with a parent); what is chosen at hatching (name, personality, avatar) and what can change later; how the permanent account name relates to the name the family sees; how a hatched agent gets its permissions (an agent holds a subset of its owner's grants, per ADR 0003's proposal); whether the house agent and the parents' agents are hatched the same way.
