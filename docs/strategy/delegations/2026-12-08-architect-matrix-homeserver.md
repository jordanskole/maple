---
status: done
to: architect
sent: 2026-12-08
---
# Recommend the Matrix homeserver, where it runs, and how it is configured as code

## Brief
Brief from chief-of-staff (2026-12-08): Jordan wants the family chat built on the Matrix spec with our own web client; please recommend the homeserver, where it runs, and how it is configured as code.

### Goal
The family chat is the core interface (docs/strategy/decisions.md, vision.md). Jordan has now said what he means by "Matrix", which is narrower than the inbox spec you reviewed on 2026-12-07 and removes several of your objections then. I need a recommendation he can decide on, because the server name and the homeserver software are among the hardest things in the project to change later.

### What Jordan means by Matrix (his words, 2026-12-08)
- The Matrix spec, self-run. Not matrix.org, not a hosted service.
- The Matrix SDK in our own client, not existing Matrix clients. `apps/web` (TanStack Start SPA, already merged) is the only client for now. No iOS or other clients yet.
- The server name is the family's own domain (Jordan will give it to you; keep it out of tracked files, it is household configuration).
- No server-to-server federation yet.
- He guesses an `apps/matrix` holding a continuwuity server, and does not know where it deploys (he mentioned ECS).
- He would rather build on an existing spec and protocol than roll our own, though not necessarily on existing code. He named MQTT and XMPP as other protocols to consider.

### Questions to answer
1. Homeserver: continuwuity, Tuwunel, Synapse, Dendrite or other, for five people plus agents, web only, no federation. Weigh maintenance health and who is behind each, memory and storage needs, appservice support, how accounts and logins work with our own identity layer (members have our own ids; the provider is still open in ADR 0003; a 5-year-old must never see a password), and whether data can be moved to another homeserver later.
2. Where it runs and what it costs. A homeserver is an always-on stateful process, which is against the "$0 fixed" cost shape, so give the cheapest sound option on AWS in this project (check the service is available under this AWS experience), with a monthly figure, and say what the storage sits on (my worry: an embedded RocksDB store on network file storage). Compare against the Orin exposed from home, given no VPN and that the Orin is the less available side. State the exception to "$0 fixed" plainly if there is one.
3. Configuration as code: how appservices are registered on the recommended server (file, admin command, API), how that fits a clone-and-deploy repo, and where the tokens live. How agents appear as participants (one appservice puppeting agent users is my assumption) and how a message in a room becomes a typed event for the automation runner, including an approval reply resuming a waiting run.
4. Repo shape: the homeserver is someone else's binary, so what does its box contain (config template, image pin, CDK construct, manifest) and where does it sit beside `apps/web` and our own appservice code? Fit it to the box contract in ADR 0002.
5. Lock-in and exit: the server name choice (apex domain with delegation to a subdomain?), backup and restore, and whether archiving every room event to our own store (the storage rule says empirical data is Parquet on S3) is a sound way to keep history ours whatever the homeserver.
6. Briefly, the alternatives: XMPP, MQTT, and our own chat on the serverless pieces we already have. A paragraph each on what we would gain and lose; no full designs.

### Context
- docs/strategy/open-questions/chat-interface.md (updated today), decisions.md, vision.md.
- Your own review at docs/architecture/reviews/2026-12-07-family-agent-chat-specs.md, and ADRs 0002, 0003, 0004.
- The merged scaffold: `apps/web` has a placeholder chat (one conversation, in memory, no replies); the durable-functions runner is being built now by `worker-durable-functions` with CDK in TypeScript; Neon Postgres 18 is the deployed database.
- Kids are 10, 8 and 5. Parents can read kid conversations. Nothing needs to be real time except the chat itself feeling live.

### Constraints
- Read-only research and writing. Do not create or change anything in AWS or Neon; read-only lookups are fine. Verify current facts about each homeserver project from its own docs, and mark anything you could not verify.
- The repo is public: no domain name, account ids, profile names or local paths in tracked files; keep the Prior Art naming rule.
- Write to docs/architecture/ as you see fit (an ADR, proposed). Do not edit docs/strategy/.
- Spend ceiling about $50 a month in total; slice one was estimated at $15 to $22 before chat.

### What to send back
A short summary: your recommendation on each of the six questions, the monthly cost, what is hard to reverse, what you could not verify, and the file paths you wrote. No pasted configs, logs or full documents.

## Result
Architect's recommendation, 2026-12-08 (`docs/architecture/adr/0008-family-chat-on-matrix.md`, proposed; cross-references added to `overview.md`, ADR 0002 and ADR 0004). Not decided.
- **Homeserver:** continuwuity (startup admin commands from config, delegated OpenID Connect sign-in, online backups; volunteer-run). Tuwunel a close second; Synapse the fallback at about double the cost; Dendrite out. End-to-end encryption off so agents and parents can read rooms and events can be archived.
- **Where and cost:** one small ARM EC2 instance with its own disk, Docker Compose under systemd, port 443 only. About $11 a month fixed (prices from memory), a plain exception to $0 fixed; slice one becomes roughly $27 to $36 a month. Fargate with network file storage and the Orin at home both ruled out.
- **Config as code:** appservice registered by a startup admin command, generated at deploy from the appservice box's manifest; tokens in Parameter Store. One appservice owns all agent accounts and creates rooms so parents are in any room with a kid. Room events are pushed to a function that maps sender to member id and publishes a typed event. Approval is a card in our client; a tap sends a decision event that completes the run's callback once; typed text cannot approve.
- **Logins:** no Matrix passwords; the homeserver trusts our identity provider and creates accounts on first sign-in. Adds a requirement to the provider choice (standard OpenID Connect with a claim we control).
- **Repo:** `apps/matrix/` is the homeserver box with no source; the appservice is a separate function box; a "small host for daemons" construct in the infra package. Changes ADR 0002: a daemon on AWS runs on that host, not ECS.
- **Exit:** server name is the family domain with the server at a subdomain; nightly backups to S3; archive every room event from day one (homeserver is the live copy, archive is the record).
- **Alternatives:** XMPP has the same fixed cost with a weaker browser side; MQTT is a transport; our own serverless chat is the real competitor ($0 fixed, but we own rooms, sync, unread state, media and push, and give up phone clients and bridges).
- **Hard to reverse:** the server name; the form of account names (architect recommends the member id, not a first name); Matrix as the protocol once the client is built on it; encryption once used in a room.
- **Two spikes gate it** (throwaway, need Jordan's go-ahead): homeserver on a small instance with appservice registration, backup and restore (one day); delegated sign-in against the chosen provider (half a day).
- **Not verified:** startup command accepting an appservice registration; delegated sign-in with Cognito alongside appservices; fallback sign-in methods; AWS prices; what a spend limit does to a running instance; the JS SDK handling the newer sign-in flow in a browser.
- **New risk:** the only internet-facing server in the system; someone has to keep it patched.
