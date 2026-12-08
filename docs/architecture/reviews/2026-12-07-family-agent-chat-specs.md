# Architecture review: Family Agent Chat specs (chat + connectors)

- **Date:** 2026-12-07
- **Reviewer:** architect
- **Status:** review notes for Jordan. Nothing here is decided.
- **Reviewed:** `docs/superpowers/inbox/Family Agent Chat Design Spec.md` ("chat spec") and `docs/superpowers/inbox/Family Agent Chat Connectors Design Spec.md` ("connectors spec")
- **Checked against:** `docs/strategy/vision.md`, `decisions.md`, the open questions, `CLAUDE.md`, this repo's `src/`, and a read-only look at the local `~/code/hearth` checkout (README, `package.json`, schema model names, `.env.example` variable names only).

## Verdict

**Adopt with changes.** The application-level design is careful and worth keeping: permissions enforced by the chat server and not by prompts, a hash-bound approval engine, and a reading model with no tools. The platform layer is not ready to build on. The two specs disagree with each other about where things run, and together they depart from four logged decisions without saying so.

Recommendation: keep both specs in the inbox, settle the six platform choices in "Hard-to-reverse choices" first, then revise the specs against those answers.

## What is sound

- **Structural privacy.** Room membership and power levels carry the privacy rules, with smoke checks against a real server. A prompt failure cannot put a kid's agent in the parents' room.
- **Proposals built from stored rows.** The model picks preference IDs; the text comes from the store. This removes invented preferences by construction.
- **Approval engine.** One action, one exact payload, hash checked at run time, no automatic retry of sends, expiry, append-only audit.
- **Untrusted input.** The read step and the act step are separate model calls, and the read step has no tools. Injection cases are in the test set.
- **Ports.** `ChatPort`, `ModelPort`, `InterfacePort` and the connector contract keep the chat service, SDK and model host swappable.
- **Bounded loops.** Two rounds, one envelope per kind per round, a model-call cap per plan.

## Findings, most serious first

### 1. The two specs describe different systems

| Topic | Chat spec | Connectors spec |
| --- | --- | --- |
| Where the agents run | One Node process on the home box | AWS, "on the Strands harness loop already running" |
| Store | One SQLite file at home | Hearth's hosted Postgres and a file bucket |
| Models | Local for kid chat and ranking, larger model optional | Hosted is fine for everything |
| Home machine | The home box runs everything | The Mac today, "the Jetson if it earns its place" |
| Offline | Works as an island | "Nothing in it has to work offline" |
| Repo | A new repo | Extends `jordanskole/hearth` |
| Homeserver location | Home | Open: home or AWS |

A builder cannot plan from both. The connectors spec is the later one and reads as the current intent, but it never says it supersedes the chat spec's architecture section.

### 2. Conflicts with logged decisions

| Logged decision | What the specs do | Evidence |
| --- | --- | --- |
| Jetson Orin as the home hardware | Connectors spec makes the Mac the home bridge and the Jetson optional | Connectors spec, "Where it runs" |
| Strands + Ergo as the primary reasoning stack | Chat spec defaults to a plain hand-written loop, with Strands as the alternative. Hearth's extractor, which the connectors spec reuses, calls Claude through the local Claude Code CLI on Jordan's own login | Chat spec "Open decisions"; hearth `README.md` and `src/extract/llm.ts` |
| Built on AWS | The store is Neon Postgres, which is not AWS. The bucket is "S3-compatible" with a custom endpoint variable; whether it is AWS S3 is not confirmed | Hearth `README.md`, `.env.example` |
| Everything infrastructure-as-code | Neither spec mentions IaC. Setup is hand steps plus a launchd script. The only declarative piece is the Matrix provisioning script | Both "Handoff" sections |
| Single open-source repo another household can clone | The work lands in hearth, which is a second repo, marked `private` and described as a "private family data hub". Household specifics (two named parents, Proton, iCloud, Skylight) are in the design, not in configuration | Hearth `package.json`, `README.md` |
| No secrets in git | No conflict. Both specs keep secrets out of the repo | |

### 3. The hosted agent loop does not exist yet

The connectors spec builds on "the Strands harness loop already running" on AWS. What exists in this repo is `src/agent.ts`, a script run by hand that calls Bedrock. Nothing is deployed in the project. The hosted loop, its secrets store, the Twilio webhook, scheduling and logging are all new AWS work, and the spec names no AWS service for any of them.

### 4. The home-to-cloud link is the largest unspecified risk

The connectors spec says three things that only compose with a missing piece:

- The agent loop runs on AWS.
- Mail connectors run at home beside Proton Bridge and are called by that loop as MCP servers.
- "Nothing at home needs a public address."

So the home machine holds an outbound connection over which the cloud side can search and read both parents' full mailboxes and save drafts. That connection's authentication, the tool allowlist enforced on the home side, and what happens when it drops are not designed. If the AWS side is compromised, this link is the path to all personal mail. The same gap applies to Matrix: a loop on AWS cannot reach a homeserver at home with no public address unless the Matrix adapter also runs at home.

### 5. Process and credential isolation is thinner than the rules imply

- **Chat spec.** All agents run in one process with one SQLite file and every agent's Matrix token. The server enforces room rules, but inside the process nothing separates one kid's agent from another's or from the house agent. Acceptable for v1 if stated; it is currently stated as a server guarantee only.
- **Connectors spec.** "Each connector process holds one account's login" is good. But all three accounts are signed in to one Bridge instance under one OS user and keychain, so the isolation depends on service users and the firewall rule being set up correctly. That setup needs to be code, not a hand step.
- **Apple app-specific passwords** reach a parent's iCloud mail and contacts, not only the calendar. The spec notes this, then stores them in the cloud secrets store. Recommendation: hold them on the home side with the Bridge logins, or accept the wider blast radius knowingly.
- **Agent tokens and the provisioning account.** Where the Matrix tokens live, and where the power-level-100 provisioning credential lives, is not stated.

### 6. Approval authority is a thumbs-up from a Matrix session

Approval of sends, calendar writes and (later) purchases is a reaction in an unencrypted room. Whoever holds a parent's unlocked phone, or admin on the homeserver, can approve. That is reasonable for a text to a sitter. It is weak for anything that spends money. Recommendation: decide now whether money actions need a stronger confirmation step, because the action record and the interface contract would carry it.

### 7. Personal agents read raw mail with tools available

The "reading model has no tools" rule is clear for the house mailbox. For the personal agents it is not: answering questions about a mailbox needs `mail.search` and `mail.read` in the same turn that sees message text. Draft-only limits the damage, since an injected instruction cannot send. It can still plant a draft addressed to an attacker for a parent to send by mistake. The spec should say which rule applies to personal agents.

### 8. Reliability for an always-on box

- **No backup or restore story** for the homeserver database, the SQLite file or the agent tokens. A dead disk on the Orin loses the family's chat history and every stored preference.
- **The Mac is not always on.** Hearth's own README says its checks hold "while the Mac is awake". Mail collection, extraction, personal-agent reads and draft saving all stop when it sleeps.
- **Extraction depends on Jordan's Claude Code login.** Hearth's README says extraction fails when he is logged out.
- **Phones need the VPN up to reach chat.** Every family phone, the kids' included, needs a working VPN client away from home. Failure looks like "the chat app is broken".
- **Spend limit.** If the project has a spend limit and it trips, AWS pauses the project and the house system stops with it. Only the chat spec caps model calls (20 per plan). The connectors spec has hourly extraction, morning briefs over whole inboxes and an evening digest with no budget.
- **Memory on the Orin.** Homeserver, Node runtime and a local model share one small box. The chat spec flags this for the homeserver choice only.

### 9. AWS service availability in this project

Checked against the AWS supported-services list for this sign-up type. The specs name almost no AWS services, so this is about what a build would reach for.

| Need | Likely service | Available here |
| --- | --- | --- |
| Models | Bedrock | Yes, in use |
| Secrets | Secrets Manager, Systems Manager Parameter Store | Yes |
| Twilio webhook | Lambda function URL or API Gateway | Yes, in `us-east-2` only |
| Always-on loop | ECS, EC2, Lightsail, Bedrock AgentCore | Yes |
| Postgres on AWS | RDS, Aurora, Aurora DSQL | Yes |
| Managing the Orin from AWS | Systems Manager | Yes |
| Managing the Orin from AWS | IoT Greengrass | **No.** Listed as not supported under AWS IoT |
| VPN to home | AWS Client VPN, Site-to-Site VPN | **No.** Both are on the unsupported list |
| Simple container hosting | App Runner | Not on either supported list |

Two consequences. Greengrass drops out of the options in `open-questions/iac-tool.md`. The "private VPN" must be a non-AWS product (WireGuard, Tailscale or similar), which is a dependency outside the "built on AWS" decision.

### 10. Rough running cost

I have not priced this. Shape only:

- **Fixed and small:** a Twilio number and registration fees, a paid Proton seat for the house agent, the Neon plan, and any always-on AWS compute if the loop or homeserver lives there.
- **Variable and uncapped:** model tokens. Reading mail hourly and briefing two parents daily over full inboxes is the cost driver, and the connectors spec sets no ceiling.

## Open questions the specs would settle

| Open question | Owner | How the specs settle it | My view |
| --- | --- | --- | --- |
| `chat-interface.md` | product | Self-hosted Matrix, continuwuity, Element X, federation off. The vision leaned hosted, with self-hosting "only if necessary" | Jordan stated self-hosted, so this is his to confirm. Architecture cost: it is the largest operations commitment in either spec (backups, upgrades, TLS, VPN, push). Agree only with a backup and restore plan and a spike on the Orin |
| `local-vs-cloud-split.md` | architect | Two different answers. Chat spec: kid chat and ranking local, options hosted. Connectors spec: hosted is fine, including both parents' mail | Do not treat as settled. "Kid conversations stay on the box" is a good privacy rule only if a local model on this Orin is good enough for children, including spotting the safety exception. That needs a spike |
| `orchestration-platform.md` | architect | Implicitly: one Node process plus a homeserver on the box, launchd on the Mac, one MCP server per connector | Agree with the direction of plain processes and no Kubernetes. Disagree with the Mac and launchd as the long-term home. MCP per connector is justified for mail, where it isolates credentials; I would not make it the rule for every connector yet |
| `iac-tool.md` | architect | Not settled. Ignored | Still gates build work. The specs add a constraint: any tool must also cover Neon or replace it, and Greengrass is out |
| `siri-ssh-bridge.md` | architect | Not settled. The voice section adds a second voice path (speakers through the home bridge, a hosted voice service) without mentioning Siri | Reconcile before voice is designed |
| `external-integrations-priority.md` | product | The build order settles it | Product's call |

Two choices are settled that are not yet open questions: **the data store** (Neon Postgres with hearth's append-only schema) and **the repo boundary** (hearth as the core). Both deserve an entry.

## Hard-to-reverse choices for Jordan to confirm before any build

1. **Which repo and which store is the core.** Hearth with Neon, or this repo on AWS. This sets the data format for all family data and decides whether the open-source, clone-and-deploy decision still holds.
2. **Matrix server name.** It is baked into every user ID and room and cannot be changed later. The specs use the placeholder `home.example`. The custom event namespace (`fam.plan`, `fam.action`) is the same kind of choice.
3. **Homeserver implementation.** Moving between homeserver implementations in practice means new accounts and lost history. continuwuity is a young project. Small blast radius for one family, but real.
4. **Where family data is processed.** Both parents' mail and, depending on the split, kids' conversations passing through a hosted model. Includes the provider's terms on under-18 users, which the chat spec flags and the connectors spec does not.
5. **The house agent's outside identities.** A phone number registered under Jordan's own name through the Sole Proprietor path (one campaign, one number), a Proton address and an Apple Account. Contacts learn these, and the registration is tied to a person.
6. **Network exposure.** The VPN product on every family phone, the public Twilio webhook, and the home-to-cloud link from finding 4.

Cheaper to change later, so not blocking: encryption off in agent rooms (turning it on later is possible; turning it off again is not), the Matrix SDK, MCP versus in-process connectors, the calendar provider.

## Missing or assumed

- Deployment of anything: IaC, how the Orin or Mac is provisioned, updates, rollback.
- Backup and restore for every store.
- How family members get, recover and lose Matrix accounts and devices.
- Where agent tokens and the provisioning credential are stored.
- Logging, monitoring and alerting. "Reports in `#parents`" assumes the chat path is up.
- Push notifications. The chat spec notes they pass through Apple or Google; it does not cover the push gateway the homeserver must reach or what message content it sees.
- A valid TLS certificate for a homeserver reachable only over a VPN.
- A cost ceiling and what the system does when it is reached.
- How a second household would configure any of this.
- Disk encryption on the home box, given unencrypted rooms.

## Not verified

- **Element X against continuwuity over a VPN.** I did not confirm client requirements (sliding sync, certificates). The chat spec's first spike should cover it.
- **matrix-bot-sdk maintenance.** Search results were inconclusive. The Element fork `@vector-im/matrix-bot-sdk` shows newer versions than the upstream 0.7.1 the spec pins.
- **Proton Bridge on ARM64 Linux.** I found no official ARM64 build, only community packages and source builds. This matters if Bridge moves to the Orin.
- **continuwuity on ARM64.** The project's registry lists `linux/arm64` images. Not run on the Orin.
- **Which Orin.** RAM is not stated in either spec or in the strategy docs.
- **The bucket provider** and the Neon plan in use.
- **The AWS skill lookup** required by `CLAUDE.md` was not possible; the aws-mcp tools failed to load this session. Availability comes from the public AWS documentation page instead.

## Questions for Jordan

1. Is hearth the core, and if so does it merge into this repo or replace it? Does "built on AWS, open source, clone and deploy" still stand given Neon and a private repo?
2. Is the Orin still the home machine, or is it the Mac until the Orin proves itself?
3. Must kids' conversations stay on the box, or is a hosted model acceptable for them?
4. Homeserver at home or on AWS, and under what domain name?
5. Which Orin model and how much RAM?
6. Is a spend limit set on the project, and what monthly ceiling is acceptable?
7. Should money-spending approvals need more than a reaction in chat?

## Sources

- [AWS: supported services for the new sign-up experience](https://docs.aws.amazon.com/accounts/latest/reference/supported-services-sign-up-new.html)
- [continuwuity container registry](https://forgejo.ellis.link/continuwuation/-/packages/container/continuwuity/sha256:b95f84147b643b2f188a6036ace21851470e20db7e2bcbcb1e1097ef742acef7)
- [matrix-bot-sdk on npm](https://npmjs.com/package/matrix-bot-sdk) and the [Element fork](https://socket.dev/npm/package/@vector-im/matrix-bot-sdk/overview/0.7.1-element.8)
- [Arch Linux ARM: protonmail-bridge](https://archlinuxarm.org/packages/aarch64/protonmail-bridge)
