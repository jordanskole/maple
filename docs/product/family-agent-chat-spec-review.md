# Product review: Family Agent Chat specs (inbox)

2026-12-07 · product · requested by chief-of-staff

Reviewed, not edited:

- `docs/superpowers/inbox/Family Agent Chat Design Spec.md` ("chat spec")
- `docs/superpowers/inbox/Family Agent Chat Connectors Design Spec.md` ("connectors spec")

Product lens only. Service choice, orchestration, IaC and the local/cloud split are the architect's. Everything here is a recommendation; only Jordan decides.

Not checked: the `jordanskole/hearth` repo and Duet. Both specs lean on them and I have only the specs' description of them.

## Verdict

**Adopt with changes.** The guardrails are good and worth keeping almost as written. The ordering is the problem: the chat spec's first slice is a large build for a job the family does once or twice a year, while the most useful everyday slice (calendar and school mail onto Skylight) sits in the connectors spec and does not need Matrix at all. The two specs also settle the chat-interface question against the vision's stated leaning and change what the project is (hearth as the core, the Orin optional) without that being decided.

## What is good and should survive

- Both specs name "a failure even if it works" lists. They are the right anti-goals: a kid feels watched or spoken for, an invented preference reaches the family, a message goes out that a parent did not see, one parent's mail reaches the other.
- "Stated by Jordan" is kept apart from "Proposed in this draft". That makes this review possible.
- Kid agents as advocates, not impersonators, with preferences that trace to something the kid said.
- Personal agents that draft and never send. Low-risk way to earn trust.
- Skylight follows the iCloud family calendar, so the wall screen improves with no new app for anyone.

## Findings, most serious first

### 1. The first slice is the wrong first slice

Chat spec v1 delivers one flow: trip planning with a house agent, one agent per kid, a typed protocol and a vote. That job comes up rarely. To get it, the family needs a homeserver, a new app on every phone, and three or more agents. Between trips the spec gives nobody a reason to open the app, so by the next trip the habit is gone.

The vision calls this an operations hub for week-to-week life. The slices that match are in the connectors spec, steps 1 and 2: read the calendars, publish hearth's appointments to the family calendar, Skylight shows them. The connectors spec itself says these steps do not wait for Matrix.

Recommendation: make "school mail and calendar land on Skylight, plus a morning summary" the first slice. Bring chat in second with a thin version (family room, parents room, house agent that answers schedule questions). Keep trip planning with kid agents as a later showcase once the app is used weekly.

### 2. Adoption risk: a new app competing with whatever the family uses now

The specs put bridges to iMessage and SMS out of scope, so everyone must install Element X and, off home Wi-Fi, be on a private VPN. Neither spec says what the family uses today or whether Heather and the kids would switch. "The rest of the family won't use it" is the standard way a home system fails, and it is not on either failure list.

A parent would have about six rooms: family, parents, inbox, agents, a personal-agent room, and one per plan. Scheduled posts include a morning family summary, a personal morning brief, an evening inbox digest, a weekly audit card, review questions and approval cards. Nobody has added up what a normal day's notifications look like per person.

Whether notifications arrive reliably on a phone that is off the VPN is a question for the architect, and it decides whether this works for anyone but Jordan.

### 3. Heather is designed for, not with

Nothing in "Stated by Jordan" records Heather's input. The connectors spec signs her mailbox into Bridge on a machine Jordan administers, runs her mail text through a hosted model, and gives her an agent that briefs her each morning. The spec's own failure list says one parent's mail must not reach the other, yet the person running the box can technically reach both. That may be fine in this household. It needs her explicit yes, and her view of whether a morning brief is something she wants.

Approvals also assume either parent can approve anything. Nothing covers the case where they disagree, or where one approves something the other asked for differently.

### 4. Kids: big parenting choices are set as defaults

- Each kid gets a private chat with an AI that parents cannot read. That is listed as an open decision, which is right, but it is the most consequential one in the spec and is seventh in the table.
- The one safety path depends on a model noticing danger in a kid's message. With a small local model that is a promise the system may not keep. Parents should not treat it as a safety net.
- Kids are told the server owner can read any room. That sits awkwardly beside "a kid must not feel watched".
- The specs never give the kids' ages, how many there are, or whether each has a phone. A young kid without a phone has no way in. The vision's Siri bridge, which is the most natural path for a kid, appears in neither spec.
- Outside a trip plan, a kid's agent has no job. Either it is a general chat companion (a separate decision) or it sits idle.
- The vote does not bind the parents. Kids should hear that before the first vote, not after.

### 5. Approve-every-message will wear thin

One approval per outbound message, expiring in 24 hours, with no standing approvals. For the model cases (cancel a subscription, book car service) a thread takes several replies over days, each one a card. For a sitter text, a parent texting directly is faster than approving a card. The spec lists task-level approval as an alternative; I would not ship outbound texting or multi-reply email threads until that question is settled, because the per-message default makes them slower than doing it by hand.

### 6. The two specs disagree with each other

The chat spec says one box at home runs everything and kid conversations stay on local models. The connectors spec, a day later, says nothing needs to work offline, the agent loop runs on AWS, and the homeserver might be on AWS. What kids were going to be told about where their words go depends on which is true. The detail is the architect's; the product consequence is that the kid privacy promise is currently undefined.

## Scope and connector order

Order in the connectors spec: hearth core, calendar, personal agents, house mailbox, action engine (send mail, write calendar), texting, stores (Kroger), voice.

- **Calendar first: agree.** Highest frequency, whole family benefits, lowest risk.
- **Personal agents third: agree, for Jordan first.** Add Heather's when she asks for it.
- **House mailbox fourth: not useful alone.** A new address receives nothing until it is used to send. Fold it into the action-engine step.
- **Kroger seventh: too late.** Groceries are a weekly job in the vision, and add-to-cart with a person checking out is low risk and needs no approval engine for money. I would move it ahead of texting.
- **Texting sixth: lowest value for its cost.** Carrier registration, a public privacy page, consent records, quiet hours, all for texts a parent can send faster directly. Starting the registration early is cheap; building it should wait for a concrete weekly job.
- **Target and Costco: no sanctioned path.** The vision names Target. Jordan should know it is effectively dropped unless website automation is accepted.
- **Voice last: agree**, but note it replaces the vision's Siri bridge with a phone number and house speakers without saying so.

Suggested order: calendar and Skylight publish, thin chat with the house agent, Jordan's personal agent, Kroger cart, action engine with house email, then texting, kid agents and trip planning, voice.

## Open questions the specs would settle

| Open question | What the specs do | My view |
| --- | --- | --- |
| `chat-interface.md` | Settle it: self-hosted Matrix (continuwuity), Element X on phones, VPN for access. The vision's leaning is a hosted service, self-hosted only if necessary. | Do not accept by default. Jordan's "self-hosted is fine" is recorded as stated, so the leaning may have changed, but no reason is given for why hosted no longer works. The need that drives self-hosting appears to be per-agent accounts and enforced room permissions. Worth confirming whether a hosted option meets that before taking on a server the family depends on. |
| `external-integrations-priority.md` | Settle it through the build order above. Skylight needs no connector. Target and Costco drop out. | Agree on calendar first and Skylight via iCloud. Disagree on Kroger and texting positions, as above. |
| `mail-scanning-service.md` | Do not address it. | Stays open. Note the "never open attachments" rule would have to be revisited, since scanned mail arrives as attachments. |

## Conflicts with the vision or logged decisions

- **Orin as the hub (vision, decision 2026-12-06).** The connectors spec makes the home machine "the Mac today, the Jetson if it earns its place". That demotes the central premise.
- **Single open-source repo (decision 2026-12-06).** The chat spec goes to "a new repo"; the connectors spec extends `jordanskole/hearth`. Neither lands in this repo. The relationship between hearth and jarvis-maple-edition is undefined, and it is the biggest unstated question in either document.
- **Strands as the reasoning stack (decision 2026-12-06).** The chat spec defaults to a plain loop with Strands as the alternative. The connectors spec uses Strands. Architect's to resolve.
- **Local models for privacy (vision).** Covered in finding 6.
- **Siri bridge (vision, roadmap Later).** Absent from both.
- **Roadmap ordering.** The roadmap puts external integrations in Later, after the open questions are resolved. The connectors spec has by-hand steps that start now (Twilio registration, new Proton and Apple accounts).

## Questions for Jordan

1. What does the family use to talk to each other today, and would Heather and the kids move to a new app? If not, is a bridge to the current one a requirement, not a later extra?
2. How old are the kids, how many, and which have their own phone?
3. Has Heather seen this? Specifically: her mailbox on Bridge, her mail read by a hosted model, a daily brief, and approving the house agent's messages.
4. What is hearth to this project: the thing jarvis-maple-edition becomes, a part it absorbs, or a separate system? And who uses Duet today?
5. Is the Orin still the hub, or is it now optional?
6. Why self-hosted chat? What did the hosted options fail to do?
7. Should kids have a private AI chat that parents cannot read, and what should a kid's agent do when no plan is running?
8. Which job would you most like off your plate in a normal week? My read is school mail and calendar onto Skylight, then groceries. Trip planning reads as the exciting demo, not the weekly need.
9. For outside errands, would you approve a goal and limits once, or do you want to see every message?
10. Is Target dropping out acceptable?

## What would make this a failure even if it works (additions)

- Only Jordan opens the app after the first month.
- A parent mutes the inbox room because of card volume, then misses the one that mattered.
- A kid learns after voting that the vote did not count.
- A parent relies on the safety exception and it does not fire.
