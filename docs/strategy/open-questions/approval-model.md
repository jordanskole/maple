---
status: open
owner: product
opened: 2026-12-07
---
# How do parents approve what the house agent does outside the house?

**Why it matters:** The inbox connectors spec has a parent approve every outbound message with a chat reaction. Product: that makes errands slower than doing them by hand. Architect: a reaction in an unencrypted room is weak for anything that spends money. The answer gates texting, multi-reply email threads, and store carts.

**Options so far:**
- Approve every message by reaction (connectors spec).
- Approve a goal and limits once per task, then the agent works inside them.
- A stronger step (beyond a chat reaction) for anything that spends money.
- Standing "always allow" approvals are listed as out of scope in the spec.
- Added 2026-12-07 (Jordan, see decisions.md): the house agent spends through Privacy.com virtual cards with limits. This gives the "stronger step for money" a concrete form: a parent's approval grants a card with a cap (per merchant, per purchase or per month), and the cap holds even if the agent or the approval flow is wrong. Settled 2026-12-07 (see decisions.md): the agent creates cards and sets limits after a parent's approval; a payment box holds card numbers and enters them at checkout, so the model never sees them and only names the card (this replaced an earlier same-day answer that merchant-locked numbers could be visible to the agent); Lob.com checks need approval per check. Still to settle: what Privacy.com's API allows and on which plan (unchecked); how declined charges are reported in the chat.
- Added 2026-12-07 (from the review of Prior Art's automation system, see `platform-framing.md`): approval as a step inside an automation. "Await approval" is an action that suspends the run until a parent replies in the family chat, so approving a task rather than every message falls out of how the automation is written. Prior Art had no approval steps; this would be new.
