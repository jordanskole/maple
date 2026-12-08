# Vision — jarvis-maple-edition

An always-on, headless **Jetson Orin** in the house that acts as the family's home assistant and operations hub.

## Brains
- **AWS Ergo via Strands** for heavy reasoning (Bedrock, profile `skole-family`, `us-east-2` — see `CLAUDE.md`).
- **Local models on the Orin** for tasks worth keeping local (latency, privacy, cost, offline). The Orin was chosen over a 16GB Pi 5 (~$100 more) to make local inference practical.

## Shape
- Not a single app in a single place. The system is a set of services ("boxes"), each deployable to AWS or to the Jetson when it has to bridge to on-prem. hearth (the earlier spike, ported here) is one such service.

## Principles
- **Built on AWS**, with **everything infrastructure-as-code** in this repo.
- **Single open-source repo**: another household can clone it and deploy to their own AWS account. Account, Region, household details, and integrations are configuration; no secrets in git.

## Inside the house
- Smaller devices — monitors, cameras, etc. — interface with the system.
- The existing Siris call the Orin over SSH for anything more advanced than Siri can handle.
- Primary human interface: a Slack/Discord-style family chat with agents as participants (think C-3PO and R2-D2 in the group chat), fun enough that the kids use it. The family is on iMessage today, which can't do this. Hosted or self-hosted is open (`open-questions/chat-interface.md`); no VPN on family phones.
- Agents: a house agent, a personal agent for each parent, and an agent for each kid that learns and represents that kid's preferences. Parents can read kid conversations.

## Outside the house
- Communications: email (Proton Bridge), calendars.
- Skylight app.
- Week-to-week operations: Target, Kroger, and similar.
- Twilio for human-facing calls and SMS.
- Possibly a mail-scanning service (receives, opens, and scans physical mail).
- Privacy.com virtual cards with spending limits: how the house agent spends money, with the cap enforced by the card.
- An "accountant" agent that helps run household finances (possibly Lob.com for checks); see `open-questions/accountant-agent.md`.

## Limits
- Running cost target: about $50 a month.

## The team building it
- **chief-of-staff** — macro strategy, decisions, sequencing; delegates.
- **product** — what we want and why.
- **architect** — big building blocks (orchestration, local vs cloud, integration patterns).
- **workers** — implementation, spawned and named by Jordan in their own terminals.

Most of this is still undecided; see `open-questions/`.
