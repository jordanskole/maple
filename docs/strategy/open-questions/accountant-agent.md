---
status: open
owner: product
opened: 2026-12-07
---
# What does the "accountant" agent do, and when?

**Why it matters:** Jordan plans an agent that helps run the household finances, possibly sending checks through a service such as Lob.com. It moves real money, so it raises the bar on `approval-model.md`, and it is new scope not in the inbox specs.

**Options so far:** Unscoped. Lob.com mentioned for checks. Not in the first slice.

**Update 2026-12-07:** Privacy.com virtual cards with limits are how the house agent will spend money (see decisions.md), which gives the accountant agent a bounded way to pay by card. Checks through Lob.com are not covered by a card cap; decided 2026-12-07 that each check needs its own approval.
