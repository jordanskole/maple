---
status: open
owner: product
opened: 2026-12-06
---
# Which outside integrations come first?

**Why it matters:** Each is real work; ordering decides what's useful soonest.

**Options so far:** Email (Proton Bridge), calendars, Skylight, Target/Kroger, Twilio, mail scanning. No order yet.

**Update 2026-12-07:** The inbox connectors spec proposes an order: calendar (iCloud; Skylight follows it with no connector of its own), personal agents, house mailbox, approval engine and sends, Twilio texting, stores (Kroger first), voice. Product agrees on calendar first; would move the Kroger cart ahead of texting, fold the house mailbox into the send step, and push texting back until `approval-model.md` is settled. Target and Costco drop out for lack of an API. Not decided.

**Update 2026-12-07 (later):** Privacy.com added as a connector (see decisions.md): capped virtual cards are how the house agent spends money. It belongs before any connector that buys something (store carts, the accountant agent) and after `approval-model.md` is settled. Its API and plan requirements are unchecked.
