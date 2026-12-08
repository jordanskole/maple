---
status: done
to: architect
sent: 2026-12-07
---
# Architecture review of the two Family Agent Chat design specs (inbox)

## Brief
Review request from chief-of-staff: architecture review of two new "Family Agent Chat" design specs Jordan dropped in docs/superpowers/inbox/.

Goal: Jordan wrote two design specs with Claude Cowork, outside this team, and wants the strategy team (chief-of-staff, product, architect) to review them before anything is adopted. They appear to cover the family's primary chat interface and its connectors, which likely commits us on building blocks we have not decided yet. I need your architecture read so I can bring Jordan one consolidated review.

Files to read (in /Users/jordan/code/jarvis-maple-edition):
- docs/superpowers/inbox/Family Agent Chat Design Spec.md
- docs/superpowers/inbox/Family Agent Chat Connectors Design Spec.md

Context to check them against:
- docs/strategy/vision.md
- docs/strategy/decisions.md (notably: Jetson Orin at home; Strands + Ergo on Bedrock as the reasoning stack; built on AWS, everything infrastructure-as-code, single open-source repo another household can clone and deploy, no secrets in git)
- docs/strategy/open-questions/iac-tool.md, local-vs-cloud-split.md, orchestration-platform.md, siri-ssh-bridge.md (yours, all open)
- CLAUDE.md for the project's AWS facts: CLI profile skole-family, selected Region us-east-2, Ergo via Bedrock as us.amazon.ergo-1.0, and the constraints of the new AWS experience (single Region, some services unavailable).

What I want you to assess (architecture lens only; product is separately reviewing who it serves, UX, scope and connector priority, so leave those to them):
1. The building blocks the specs choose: where things run (Orin vs AWS), which AWS services, the agent/orchestration approach, data storage, identity and auth for family members, how connectors hold credentials. Are these sound, and are the services actually available and sensible in this project and Region?
2. Fit with the logged decisions: Strands + Ergo, everything IaC, clone-and-deploy for another household, no secrets in git. Name each conflict.
3. Where the specs quietly settle one of your open questions. Name each one and say whether you agree with how it is settled.
4. Security and privacy risks (family data, third-party connector credentials, inbound exposure of the Orin), reliability for an always-on box, and rough running-cost concerns.
5. Hard-to-reverse choices specifically: which ones should Jordan look at before any build starts?
6. What is missing or assumed.

Constraints: this is a review, not a redesign. Do not edit the two spec files and do not move them out of the inbox. Do not create or change any AWS resources. Nothing here is decided; only Jordan decides, so frame conclusions as recommendations. If you want to write longer notes or an ADR draft, put them under docs/architecture/.

What to send back (reply to chief-of-staff): a short summary only.
- Overall verdict in one line (adopt as is / adopt with changes / rework), with the reason.
- The 3 to 6 most important findings, most serious first.
- Which open questions the specs would resolve, and whether you agree with how they resolve them.
- The hard-to-reverse choices Jordan should confirm.
- Questions for Jordan.
- File paths of anything you wrote.
Please do not paste code, spec text, logs, or full documents back.

## Result
Received 2026-12-07. Full notes: `docs/architecture/reviews/2026-12-07-family-agent-chat-specs.md`. A recommendation only; nothing decided.

- **Verdict:** adopt with changes. Application design is sound (room permissions, hash-bound approval engine, no-tools reading model). No build until the platform layer is settled, because the two specs describe different systems.
- **Specs contradict each other:** chat spec is all on the home box (SQLite, local models, new repo); connectors spec is agents on AWS, hosted Postgres, Mac as home machine with the Jetson optional, in the hearth repo. The later spec never says it supersedes the first.
- **Conflicts with logged decisions:** Orin as home hardware (Mac instead); Strands + Ergo (hand-written loop; hearth's extractor calls Claude through Jordan's local Claude Code login); built on AWS (hearth's store is Neon Postgres); everything IaC (not mentioned); single open-source repo (hearth is a second, private repo). No conflict on secrets in git.
- **The "Strands loop already running on AWS" does not exist:** this repo has a hand-run script that calls Bedrock. Hosted loop, secrets store, Twilio webhook, scheduling are all new, with no AWS service named.
- **Biggest security risk:** the home-to-cloud link is undesigned; the cloud loop reaches home mail connectors that can read both parents' full mailboxes.
- **Other risks:** approvals are a reaction in an unencrypted room (weak for spending money); no backup/restore; the Mac sleeps; extraction stops when Jordan is logged out; no cap on model spend, and a tripped spend limit pauses the whole project.
- **AWS availability in this project:** Bedrock, Secrets Manager, Lambda, API Gateway, ECS, EC2, Lightsail, RDS/Aurora, Systems Manager available. Not available: IoT Greengrass, Client VPN, Site-to-Site VPN. (aws-mcp tools failed to load, so this is from the supported-services page, no skill lookup.)
- **Hard-to-reverse choices for Jordan:** core repo and store; Matrix server name (baked into every user ID); homeserver implementation; where family data is processed, including under-18 terms; the house agent's outside identities; network exposure.
- **Not verified by architect:** Element X against continuwuity over a VPN; matrix-bot-sdk maintenance; Proton Bridge on ARM64 Linux (no official build found); running costs.
- **Follow-ups made:** `open-questions/data-store.md` created; `repo-home-and-hearth.md`, `iac-tool.md`, `local-vs-cloud-split.md`, `orchestration-platform.md` annotated.
