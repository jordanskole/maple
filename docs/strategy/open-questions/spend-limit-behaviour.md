---
status: open
owner: architect
opened: 2026-12-07
---
# What happens to the system when the project's spend limit is near or hit?

**Why it matters:** Architect verified (2026-12-07) that this project's spend-limit controls deny function invocations, model calls, and creating functions, queues and schedules as the limit nears. Chat, automations and deploys would all stop together. The daily token budget (decisions.md, 2026-12-07) exists to keep the project from ever reaching that point, but it only covers model spend.

**Unknown:**
- Whether a spend limit is set on this project today, and at what amount (Jordan can see it in AWS Settings > Billing).
- Whether a suspended automation run can resume while the controls are active, or whether approvals waiting at that moment are lost.
- What a household cloning the repo should be told to set.

**Options so far:** set the project limit comfortably above the $50 target so the token budget always trips first; alert the parents' room well before the limit; test resume behaviour as part of the durable-functions spike if it can be done safely.
