---
status: resolved
owner: jordan
opened: 2026-12-06
---
# What is the primary chat interface?

**Resolved:** see decisions.md, 2026-12-12 Chat is our own. Still to come: push delivery (the next step) and notifications.

**Why it matters:** It's how the family talks to the system day to day; it shapes notifications, multi-user identity, and how agents post.

**Options so far:** Hosted Zulip; Stoat; another Matrix-style hosted service; self-hosted/custom (only if necessary).

**Update 2026-12-07:** The inbox spec `docs/superpowers/inbox/Family Agent Chat Design Spec.md` proposes self-hosted Matrix (continuwuity, federation off) with Element X on phones, which is the "only if necessary" option rather than the hosted lean in `vision.md`. The connectors spec adds Duet (from hearth) as a second interface and reopens where the Matrix server runs. Reviewed by product and architect 2026-12-07; not decided. Product: don't accept self-hosted by default, no reason is given for why hosted fails, and with no bridges everyone must move to Element X plus a VPN off Wi-Fi. Architect: agrees with self-hosted only with a backup plan and a spike on the Orin; the server name is permanent (baked into user IDs) and switching homeserver software later loses accounts and history. AWS Client VPN is not available in this project.

**Update 2026-12-07 (Jordan's answers, see decisions.md):** Constraints are now fixed; the platform is not. The family uses iMessage today. Wanted: a Slack/Discord-style family chat with agents as participants, and it should be fun for the kids. Self-hosting is not required (it was suggested for extensibility and portability). No VPN: either expose the home network or deploy chat to AWS. The first slice includes a chat interface modelled on bankql's.

**Still to settle:**
- Which platform. The kids are 10, 8 and 5; Slack and Discord both set minimum ages above that in their terms, which may rule them out for kid accounts and push toward self-hosted or a custom chat. Needs checking.
- If self-hosted: at home (exposed) or on AWS, within the $50 a month target.
- ~~Whether the first-slice chat is the same thing as the family chat or a simpler interface that comes before it.~~ Answered 2026-12-07: the family-style chat is the core, so the first slice's chat is multi-person from the start (see decisions.md). Reference point for look and feel: bankql's web chat (own browser app, streamed replies, model-rendered tiles), which is single-user with no logins, so it is a style reference, not a base to reuse as is.
- Build our own (bankql-style, made multi-person) or adopt a platform and put agents in it.

**Update 2026-12-08 (Jordan's direction; not yet logged as decided):** "Matrix" means the Matrix spec run by us (not matrix.org, not hosted); the Matrix SDK inside our own client, with `apps/web` as the only client for now (no iOS or other clients yet); the family's own domain as the server name; no server-to-server federation yet. His guess at the shape is `apps/web` as the client and an `apps/matrix` holding a continuwuity homeserver, deployment target unknown. He prefers building on an existing spec and protocol to rolling our own, and named MQTT and XMPP as alternatives to look at. This answers "build or adopt" as: adopt the protocol and a homeserver, build the client. It also removes the earlier objections about a VPN, moving everyone to a third-party client, and federation.

**Chief-of-staff's view (2026-12-08):** Matrix as Jordan defines it is the right protocol of the three (MQTT is a transport with no rooms or history; XMPP is a real chat protocol with a weaker web SDK and less momentum). The homeserver is a box of config and infrastructure, not source: someone else's image plus a config template, with our code in the web client and in an appservice that carries the agents. The price is one always-on stateful server (an exception to $0 fixed cost) and a second account system to map onto our member ids.

**Architect's recommendation (2026-12-08, `docs/architecture/adr/0008-family-chat-on-matrix.md`; not decided):** continuwuity on one small EC2 instance, about $11 a month fixed; sign-in delegated to our identity provider (no Matrix passwords); one appservice for all agents; every room event archived to our store; encryption off; server name is the family domain with the server at a subdomain; account names are member ids. Two throwaway spikes gate it. Summary in `delegations/2026-12-08-architect-matrix-homeserver.md`. Awaiting Jordan: Matrix yes or no against our own serverless chat; the fixed cost; the server name; the account-name form; the identity provider (now on the critical path, `identity.md`); go-ahead for the spikes.

**Update 2026-12-08 (Jordan, see decisions.md):** start with the homeserver on the Orin while the pieces are fitted together; the EC2 host is the later step. Chief-of-staff's suggested terms, not yet confirmed: home network only at first (no port opened to the internet), the real server name from the start only if the name is settled (otherwise a throwaway name and throwaway data), data on the NVMe drive or treated as disposable while the Orin runs from an SD card, nightly backup to S3 either way. Moving later is a copy of the database to another ARM host under the same server name.

**Decided 2026-12-08 (see decisions.md):** first pass is home network only; the server name is the family's real root domain from the start. Still open: homeserver confirmed by the Orin pass, account-name form, the identity provider, when and how chat becomes reachable away from home.

**Account names: decided 2026-12-08, first names for people** (see decisions.md; Jordan's own account is created in that form in the Orin pass). The reasoning as recorded while it was a lean: Architect recommended member ids so a child's name is not in every event. Chief-of-staff's view after weighing it: first names, because readability in events, logs and other clients is a daily benefit while the privacy gain is mostly theoretical with federation off. Caveat: a first name at the family domain is a child's full name, so if federation is turned on, decide then whether kid accounts may join rooms with other servers. The choice becomes permanent when the first real accounts are created. Our own mapping from Matrix account to member id is unaffected. The names themselves are household configuration and stay out of the repo.

**Proven on the Orin 2026-12-08 (per worker `worker-matrix-orin`; `delegations/2026-12-08-worker-matrix-on-orin.md`; PR #5):** continuwuity runs on the Orin, survives a reboot, registers an appservice from config at startup, serves the Matrix JS SDK from `apps/web`, and backs up and restores with history intact, at under 100 MiB idle. The homeserver choice holds. Remaining before the family uses it: TLS or delegated sign-in (no real family accounts over plain HTTP), backups off the Orin, the NVMe move, the identity provider, agent naming, the real chat screen in place of the dev page, and how chat is reached away from home.

**Questions sent to architect (answered above):**
- Which homeserver (continuwuity, Tuwunel, Synapse, other).
- Where it runs and the monthly cost; what its storage sits on.
- How appservices are registered as code and where tokens live; how a room message becomes an event for the runner, including approval replies.
- Repo shape for a box that is someone else's binary.
- The server name (apex domain with delegation or a subdomain), backup, and archiving room events to our own store.
- How logins map to our member ids so a small child never handles a password.

**Update 2026-12-10 (Jordan, see decisions.md):** Matrix is dropped. Two passes ran: continuwuity on the Orin, then on AWS with sign-in through Cognito. The server worked; single sign-in did not feel like one app (continuwuity's own consent page and browser session, the wrong member shown on a shared device after sign-out). Code and AWS host removed; the why is in ADR 0008's outcome. Jordan's lean: roll our own on the schema's message shape, perhaps borrowing ideas from the Matrix spec. Still to settle: that choice, and what a self-built chat must cover (live delivery, history and catch-up, read state, the agent hook).

**Update 2026-12-11 (Jordan, see decisions.md):** agents are stored definitions (a shared principal under members and agents, versioned config, owners) run by Strands through a generic `apps/agents` runner, with no `@tanstack/ai`. In the chat, `@maple ...` starts a run and the reply streams in as public run events, then stays as a message by the agent. Messages are still in browser memory; storage, live delivery between members, history and read state remain open.
