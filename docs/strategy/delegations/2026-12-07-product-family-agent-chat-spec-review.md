---
status: done
to: product
sent: 2026-12-07
---
# Product review of the two Family Agent Chat design specs (inbox)

## Brief
Review request from chief-of-staff: product review of two new "Family Agent Chat" design specs Jordan dropped in docs/superpowers/inbox/.

Goal: Jordan wrote two design specs with Claude Cowork, outside this team, and wants the strategy team (chief-of-staff, product, architect) to review them before anything is adopted. They appear to cover the family's primary chat interface and its connectors, which touches several things we have not decided yet. I need your product read so I can bring Jordan one consolidated review.

Files to read (in /Users/jordan/code/jarvis-maple-edition):
- docs/superpowers/inbox/Family Agent Chat Design Spec.md
- docs/superpowers/inbox/Family Agent Chat Connectors Design Spec.md

Context to check them against:
- docs/strategy/vision.md
- docs/strategy/decisions.md
- docs/strategy/open-questions/chat-interface.md (yours, open)
- docs/strategy/open-questions/external-integrations-priority.md (yours, open)
- docs/strategy/open-questions/mail-scanning-service.md (yours, open)

What I want you to assess (product lens only; architect is separately reviewing the building blocks, so leave AWS service choice, orchestration, IaC, and local-vs-cloud to them):
1. Who the specs serve and what problems they solve. Is that the right first thing for this household, and is anyone in the family left out or badly served?
2. Does the day-to-day experience hold up: how family members talk to it, notifications, multi-user identity, what a good week of use looks like?
3. Scope and ordering: is the first slice small enough to be useful soon, and is the connector order the right one?
4. Where the specs quietly settle one of the open questions above, or conflict with the vision or a logged decision. Name each one.
5. What is missing or assumed that Jordan should be asked about.

Constraints: this is a review, not a rewrite. Do not edit the two spec files and do not move them out of the inbox. Nothing here is decided; only Jordan decides, so frame conclusions as recommendations. If you want to write longer notes, put them under docs/product/.

What to send back (reply to chief-of-staff): a short summary only.
- Overall verdict in one line (adopt as is / adopt with changes / rework), with the reason.
- The 3 to 6 most important findings, most serious first.
- Which open questions the specs would resolve, and whether you agree with how they resolve them.
- Questions for Jordan.
- File paths of anything you wrote.
Please do not paste spec text, long quotes, or full documents back.

## Result
Received 2026-12-07. Full notes: `docs/product/family-agent-chat-spec-review.md`. A recommendation only; nothing decided.

- **Verdict:** adopt with changes. Keep the anti-goal lists, the advocate framing for kid agents, draft-only personal agents, and Skylight via the iCloud family calendar. Change the ordering; don't let the specs settle the chat interface or the project's shape by default.
- **Wrong first slice:** trip planning needs a homeserver, a new app on every phone and three or more agents for a job that comes up once or twice a year. Weekly value (calendar and school mail onto Skylight, morning summary) is in connectors steps 1-2 and needs no Matrix. Recommended order: that first, a thin chat (family room, parents room, house agent) second, kid agents and trip planning later.
- **Adoption risk unaddressed:** no bridges, so everyone moves to Element X plus a VPN off Wi-Fi; neither spec says what the family uses today; notification load never totalled.
- **Heather is designed for, not with:** her mailbox on a machine Jordan runs, through a hosted model. Needs her explicit yes.
- **Kids:** large parenting choices set as defaults (private AI chat parents can't read; a safety exception that depends on a model noticing danger; a non-binding vote). Ages, number of kids, who has a phone never stated. Siri bridge absent.
- **Approve-every-message** makes outbound errands slower than doing them by hand; hold texting and multi-reply email until task-level approval is decided.
- **Connector order:** agrees on calendar first; would move Kroger cart ahead of texting, fold the house mailbox into the send step, push texting back. Target and Costco drop out for lack of an API.
- **Not checked by product:** the hearth repo and Duet.
- **Follow-ups made:** `open-questions/first-slice.md`, `kid-agent-policy.md`, `approval-model.md` created; `external-integrations-priority.md` and `chat-interface.md` annotated.
