---
status: done
to: architect
sent: 2026-12-07
---
# Control-plane architecture: box contract, identity, per-member vaults, schema, state-machine layer

## Brief
Design request from chief-of-staff: control-plane architecture for jarvis-maple-edition (box contract, identity, per-member storage, schema, and the state-machine layer), following your spec review and Jordan's decisions today.

Goal: Jordan has reframed the project since your review. It is not one app in one place; it is a set of services ("boxes"), each deployable to AWS or to the Jetson when it has to bridge to on-prem, with shared control-plane services underneath. I need your recommendation on that control plane, with tradeoffs, so Jordan can decide the hard-to-reverse parts before any build. This is a recommendation for Jordan, not a decision.

Read first (all in /Users/jordan/code/jarvis-maple-edition/docs/strategy/):
- decisions.md: nine new entries dated 2026-12-07. In short: hearth is ported into this repo and is just one service; boxes deployable to AWS or the Orin; first slice is school mail and calendar with the family-style chat (multi-person from the start, bankql's web chat as the style reference); keep Proton, so Bridge must run somewhere; kid conversations need not stay on the box and parents can read them; no VPN (expose home or host chat on AWS); spend target about $50 a month.
- vision.md (updated), roadmap.md.
- open-questions/platform-framing.md: my summaries of the two reference systems Jordan pointed at, and the candidate mapping.
- open-questions/identity.md, member-vaults.md, state-machine-layer.md (new, yours), plus data-store.md, proton-bridge-host.md, iac-tool.md, approval-model.md, local-vs-cloud-split.md, orchestration-platform.md.

Reference systems (read-only; do not copy files out, do not open .env or credential files; iCloud paths contain tildes and spaces, so quote them):
- Prior Art source: (local path given in the message as sent; removed here under the 2026-12-08 naming rule). Jordan pointed specifically at apps/durable-functions, apps/web/src/domains/automations and packages/schemas. Its repo docs (docs/wiki/Automations.md, the CLAUDE.md files) are the fastest way in. A sibling wiki folder has PDF exports.
- jarvis-net (the earlier truck mesh network): "/Users/jordan/Library/Mobile Documents/com~apple~CloudDocs/Projects/jarvis-net". Runbooks under .claude/rules/. Relevant ideas: a broker giving each device a short-lived identity and an allowlist per role; the model server as a swappable backend with tool calling in one agent tier.
- The hearth checkout you already read.

What Jordan has said (treat as direction, confirmed today):
- Automations are the backbone and agents are actions inside them, as in Prior Art: a registry of typed events, automations as data (trigger plus ordered actions), each run a state machine saved after every step. School mail is the first automation: mail arrives, an agent extracts dates, a parent approves in the chat, it lands on the calendar.
- Agents should be able to build state machines themselves.
- There are other core services besides the automation runner: identity (Prior Art used Auth0), and core storage. He floated each family member getting their own vault (he asked what the AWS equivalent of Azure Key Vault is), with parents able to access the kids' vaults.
- That implies a "fixed" core data model and schema. "Fixed" in quotes because he can see a Directus-style box later (similar to Hygraph) with flexible models and different permissions. The core he is describing is control-plane infrastructure.
- He was happy with XState on Prior Art but wants the options for the state-machine layer compared at different distances from the metal.

What I need from you:
1. State-machine layer, the main ask. Compare the three families Jordan named, with tradeoffs and a recommendation:
   a. Whole-container workflow tools: n8n, Activepieces, Node-RED.
   b. State-machine or graph libraries: XState again, LangGraph (he said "langchain").
   c. Agent harnesses: what Strands gives us here (check the Strands docs), and OpenClaw.
   Add AWS-native options if they belong in the comparison (for example Step Functions), since Prior Art's runtime leaned on Azure Durable Functions and that part does not port.
   Judge each on: can an agent author and change a machine safely (a definition that can be validated before it runs); a human approval step that suspends a run until a parent replies in chat; durable waits, retries, run history and visible failures (Prior Art lacked the last three); running the same definition on AWS and on the Orin, including an Orin that drops offline and catches up; fit with Strands + Ergo; IaC and clone-and-deploy for another household; cost inside $50 a month; licence, since this repo is open source (check n8n's and Activepieces' licence terms rather than assuming); memory on the Orin.
2. The box contract. What a box declares (events it publishes, actions it offers, permissions it needs, where it runs) and how one deployment definition targets AWS or the Orin. This is where iac-tool.md and orchestration-platform.md get answered. Note your own finding that IoT Greengrass and AWS VPN services are not available in this project.
3. Identity. Options for five family members (two parents, three kids aged 10, 8 and 5) plus agents and boxes as non-human identities: Cognito, Auth0 as on Prior Art, or other. Parent-over-kid access, scoped permissions in the style of Prior Art's verb:resource@scope, and what a family chat needs from it. Flag any minimum-age terms that affect kid accounts.
4. Per-member vaults and core storage. Say what the AWS equivalents of Azure Key Vault are and whether a vault per family member, with parents able to open the kids', is the right shape: what goes in a vault (connector credentials, tokens, personal records?), how the parent access is expressed, and what it costs per member. Then the fixed core schema and where it lives (data-store.md), leaving room for a Directus-style flexible box later without designing that box now.
5. First-slice placement: which boxes exist for the school-mail automation and where each runs, including the Proton Bridge host (your open ARM64 question) and the link between the Orin and AWS, which you rated the biggest security risk.
6. A rough monthly cost for the recommended shape against $50, and the hard-to-reverse choices Jordan must confirm.

Constraints:
- Recommend the thinnest control plane that makes the first slice work across both locations. Say explicitly what you would defer. jarvis-net ended with solid infrastructure and the user-facing agent tier unbuilt; Jordan does not want that repeated.
- Logged decisions stand: Strands + Ergo on Bedrock, built on AWS, everything IaC, single open-source repo, no secrets in git, Orin as the home hardware. If a recommendation needs one of them changed, say so plainly rather than working around it.
- Hardware: Jordan said "Jetson Orin super developer kit". I have assumed the Orin Nano Super with 8GB; that is unconfirmed, so state your memory assumptions.
- AWS facts are in CLAUDE.md (profile skole-family, selected Region us-east-2, Ergo as us.amazon.ergo-1.0). Do not create or change AWS resources. Do not edit code or the inbox specs. The aws-mcp tools failed to load in my session and in yours earlier; say which claims you verified against current docs and which are from memory.
- Product is not involved yet. If a choice depends on a product answer (chat platform, how approval reads in chat), list it as a question instead of assuming.
- Write ADR drafts or notes under docs/architecture/.

What to send back (reply to chief-of-staff): a short summary only.
- Your recommended control-plane shape in a few lines.
- The state-machine comparison as a compact table or list: option, verdict, the one or two deciding tradeoffs. Then your pick and what would change it.
- Recommendations for the box contract, identity, vaults and schema, one or two lines each.
- First-slice boxes and where each runs.
- Rough monthly cost.
- Hard-to-reverse choices and questions for Jordan.
- What you verified versus what is from memory.
- File paths of anything you wrote.
Please do not paste code, logs or full documents. If this is too much for one pass, send the state-machine comparison first and say what is still to come.

## Result
Received 2026-12-07. Written under `docs/architecture/`: `overview.md` and `adr/0001` to `adr/0005` (state-machine layer; box contract and deployment; identity and permissions; member vaults and core store; first-slice placement and cost). All proposed, none decided.

- **Shape:** a thin, pay-per-use control plane on AWS (event intake and router, automation registry, a small runner, Cognito, one SQL core store, vault paths). A box is a manifest plus one ARM64 container image that runs on AWS (Lambda or ECS) or under Docker on the Orin. Boxes talk to the control plane through queues only; the Orin makes outbound calls only. One runner, on AWS.
- **State-machine layer:** our own typed JSON automation definition (trigger plus ordered steps, with await-approval, conditions, retry policy), compiled to XState v5, run by a thin runner we write, with a step log for run history and visible failures. Agents author by proposing a definition that must pass schema, registry, permission and static checks plus a dry run; a parent enables it. Rejected: n8n (licence not open source), Activepieces and OpenClaw (second platform), Node-RED as backbone (no per-run state), LangGraph (graphs are code; second agent framework), Step Functions as the format (each automation becomes an AWS resource; no Orin). Strands is used inside an action. Closest alternative for the run substrate: Lambda durable functions.
- **Box contract and IaC:** AWS CDK in TypeScript generating each box's queue, role and policy from its manifest; Docker Compose under systemd on the Orin, enrolled with Systems Manager; no Kubernetes.
- **Identity:** Cognito, parent-created accounts, our own stable member id; permissions `verb:resource@scope` with scopes self, kids, household; boxes use IAM roles; agents hold a subset of their owner's grants. Not Auth0. Discord's minimum age of 13 (verified) rules it out for the kids.
- **Vaults and store:** a vault per member for credentials only, as a per-member Parameter Store path at no cost; parent access is an app permission. Records live in the core store under scopes. Small fixed core schema; boxes own their raw data. Store: Aurora DSQL if a one-day spike passes, else RDS Postgres at about $15 a month.
- **First-slice boxes:** control plane, extractor (Strands + Ergo, no tools), chat (placeholder pending product) and calendar writer on AWS; mail collector (Proton Bridge plus hearth's collector) on the Orin. The collector offers no actions and pushes only mail matching a parent-approved sender list, which closes the home-to-cloud risk.
- **Cost:** about $3 to $6 fixed; model calls are the rest and are not priced (Ergo's token price not found). Guard: a daily token budget in the runner.
- **Deferred on purpose:** a runner on the Orin, local models, per-member encryption keys, moving a box between locations with one switch, parallel steps, the Directus-style box, Siri bridge.
- **Three spikes before build:** Proton Bridge headless on the Orin; hearth's schema on Aurora DSQL; Ergo's price and under-18 terms.
- **Not verified by architect:** durable functions and CDK bootstrap under this project's controls; Prisma on DSQL; Bridge on ARM64; Slack's and Auth0's age terms; most prices (from memory).
- **Follow-ups made:** open questions annotated with the recommendations; roadmap updated; awaiting Jordan's answers and confirmations.
