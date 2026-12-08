# Decisions

## 2026-12-06 — Jetson Orin (not a 16GB Pi 5) as the home hardware
- **Why:** ~$100 more buys practical local model inference, so some tasks can run on-device.
- **Decided by:** Jordan

## 2026-12-06 — Strands + AWS Ergo as the primary reasoning stack
- **Why:** Ergo (`us.amazon.ergo-1.0` on Bedrock, Region `us-east-2`) for heavy work; Strands harness already in `src/agent.ts`. Local models complement it.
- **Decided by:** Jordan

## 2026-12-06 — Team structure: chief-of-staff + product + architect + named workers
- **Why:** Keep one strategy agent's context on the macro picture. Workers run as peer sessions Jordan starts and names, so Jordan can see and talk to them; chief-of-staff delegates via SendMessage. Chief-of-staff answers first and pulls in product/architect only for depth or hard-to-reverse calls. Spec: `docs/superpowers/specs/2026-12-06-chief-of-staff-design.md`.
- **Decided by:** Jordan

## 2026-12-06 — Build on AWS; everything infrastructure-as-code; single open-source repo
- **Why:** One repo anyone can clone and deploy into their own AWS account. All AWS resources (and Orin setup) reproducible from the repo; account/Region/household details are configuration; no secrets in git; integrations optional.
- **Decided by:** Jordan

## 2026-12-06 — product and architect run on Opus; architect is the AWS service-selection expert
- **Why:** Architect's core job is knowing which AWS service to use and when, grounded in current AWS docs/skills.
- **Decided by:** Jordan

## 2026-12-07 — hearth is ported into this repo; it was the spike
- **Why:** hearth was the exploratory spike that turned into this project. Its useful parts move here and are brought in line with the logged decisions (AWS, Strands + Ergo, IaC, single open-source repo). The inbox specs' "new repo" and "extend hearth" targets are both superseded: the work lands here.
- **Decided by:** Jordan (chief-of-staff, product and architect recommended)
- **Resolves:** open-questions/repo-home-and-hearth.md

## 2026-12-07 — First slice: school mail and calendar, with a chat interface
- **Why:** It is the weekly job worth taking off the parents' plate first; trip planning (the chat spec's v1) comes up once or twice a year. Jordan wants a chat interface in this slice, modelled on bankql's; what that means concretely is being confirmed.
- **Decided by:** Jordan (product recommended the reordering)
- **Resolves:** open-questions/first-slice.md

## 2026-12-07 — Keep Proton for mail; Proton Bridge runs somewhere in the system
- **Why:** Both parents like Proton and want to keep it, and both have agreed to the parts of the design that touch their mail and approvals. Reading Proton mail needs Bridge, so a host for Bridge is a requirement. Where it runs is open (`open-questions/proton-bridge-host.md`).
- **Decided by:** Jordan

## 2026-12-07 — Kids' agents: no private chat parents can't read; conversations need not stay on the box
- **Why:** The point of a kid's agent is to learn and represent that kid's preferences, and to be fun, not to be a private channel. Parents can read kid conversations, so the spec's model-triggered safety exception is not needed. Kid chat may go through hosted models, subject to the provider's terms for under-18 users.
- **Decided by:** Jordan
- **Resolves:** open-questions/kid-agent-policy.md

## 2026-12-07 — Chat: a Slack/Discord-style family chat with agents in it; self-hosting not required; no VPN
- **Why:** The family uses iMessage today, which can't have agents in a group chat. The goal is a family chat where agents are participants. Self-hosted was suggested only for extensibility and portability, not as a requirement. No VPN on family phones: either expose the home network or deploy chat to AWS. Which platform is still open (`open-questions/chat-interface.md`).
- **Decided by:** Jordan

## 2026-12-07 — The family-style chat is the core, not a later add-on
- **Why:** Asked whether the first slice gets a private one-to-one web chat with the family chat later, Jordan said the core is still the family-style chat; even the hearth spike has the two-parent cross-section built in. So the first slice's chat is multi-person from the start (at least both parents with the house agent), not a single-user page. Platform still open (`open-questions/chat-interface.md`).
- **Decided by:** Jordan (chief-of-staff had recommended one-to-one first)

## 2026-12-07 — The project is a set of deployable services ("boxes"), not a single app in a single place
- **Why:** Jordan's meaning of "like Kubernetes": each service is a box that can be deployed to AWS, or to the Jetson when something has to bridge to on-prem. hearth is just one such service. So the repo holds several services plus a common way to define and deploy them, and placement (AWS or Orin) is chosen per service. This is about the shape of the system, not a choice to run Kubernetes itself.
- **Decided by:** Jordan
- **Resolves:** open-questions/platform-framing.md (the framing; how much shared platform to build first is still open there)

## 2026-12-07 — Automations are the backbone; agents are actions inside them; agents can build state machines
- **Why:** Jordan confirmed the reading taken from Prior Art's automation system: typed events, automations as data (a trigger plus ordered actions), each run a state machine. Agents take part as actions and should also be able to author state machines. Which technology carries the state-machine layer is open (`open-questions/state-machine-layer.md`).
- **Decided by:** Jordan

## 2026-12-07 — The control plane has core services beyond the automation runner: identity, core storage, and a "fixed" data model and schema
- **Why:** Jordan: this is control-plane infrastructure. Identity was Auth0 on Prior Art. Core storage may mean a vault per family member, with parents able to access the kids' vaults. The core schema is "fixed" in the sense that a Directus-style box with flexible models and different permissions may come later on top of it. The shape of each is open (`open-questions/identity.md`, `member-vaults.md`, `data-store.md`).
- **Decided by:** Jordan

## 2026-12-07 — State-machine layer: XState, with Lambda durable functions as the intended run substrate (pending a spike)
- **Why:** The wait/resume/rehydrate pattern was one of the best parts of Azure Durable Functions on Prior Art. Jordan wants it from the platform on day one rather than rebuilt by hand (rebuilding it on Prior Art was gnarly and the coding agents got lost). XState stays, for familiarity. Architect had recommended a runner we write, with durable functions as the closest alternative; chief-of-staff recommended spiking durable functions first. Still to prove: that durable functions work under this project's service controls.
- **Decided by:** Jordan

## 2026-12-07 — Cost shape: aim for $0 fixed, everything else pay-per-use; a daily token budget guards the spend limit; nothing so far needs real time
- **Why:** Jordan's ideal is no fixed monthly cost with serverless-style compute for the rest. Because nothing described so far needs to be real time, work can queue and wait. Architect's daily token budget in the runner (pause agent actions and tell the parents) is accepted as the guard.
- **Decided by:** Jordan

## 2026-12-07 — The Orin is the Jetson Orin Nano Super, 8GB; it exists for speech, embeddings and keeping cost down, and is the less available side
- **Why:** Jordan bought it mostly for text-to-speech, speech-to-text and embedding jobs, and keeping cost down is the second main reason for it. He would run as much as possible on it for cost, and expects it to be less available than AWS (home internet or power can go out). Other devices at home are available too. How that splits work between AWS and the Orin is with architect (`open-questions/local-vs-cloud-split.md`).
- **Decided by:** Jordan

## 2026-12-07 — Agents match a delegated agent to the task, across a ladder of models
- **Why:** Jordan's goal: work is delegated to the smallest model that can do it, from Qwen grinding on the Jetson overnight at the low end up to Ergo at the high end. The house agent and the personal agents are probably Ergo, and they should be able to delegate to smaller agents. The rungs and how a rung is chosen are open (`open-questions/model-ladder.md`).
- **Decided by:** Jordan

## 2026-12-07 — Storage rule: config lives in the database; empirical data is Parquet on S3
- **Why:** Jordan's rule, following Prior Art's pattern. What counts as each, and what it does to the store choice, is with architect (`open-questions/data-store.md`).
- **Decided by:** Jordan

## 2026-12-07 — Keep the run substrate portable; Lambda durable functions are the happy path, not baked in
- **Why:** Jordan wants the system portable. Durable functions are fine for getting from zero to one, with a later revision onto a message queue or similar. So they sit behind an adapter, and nothing else depends on them directly. Refines the earlier entry "State-machine layer: XState, with Lambda durable functions as the intended run substrate".
- **Decided by:** Jordan

## 2026-12-07 — Prisma on Postgres, hosted on Neon for phase 1; the Aurora DSQL spike is skipped
- **Why:** Jordan really likes Prisma, and hearth already runs on Neon, so phase 1 needs no database port and no spike. Neon was preferred over Prisma's own hosting because it bills on time awake rather than a hard-capped operation count. Architect had recommended Prisma on Aurora DSQL pending a one-day spike and had ruled Neon out as not AWS; chief-of-staff recommended running the spike with Neon as the fallback. Jordan chose the faster path.
- **Exception to "Build on AWS":** the Postgres host is outside AWS in phase 1. Accepted costs: a second vendor account and secret for any household cloning the repo, a resource outside the IaC, family records held outside the household's AWS account, and spend outside the AWS budget guard. To keep the door open, code writes to standard Postgres through Prisma and the host is a connection string in config; DSQL or another Postgres can replace Neon later.
- **Decided by:** Jordan
- **Resolves:** the host question in open-questions/data-store.md (the storage-rule questions there stay open)

## 2026-12-07 — Neon's paid, no-minimum plan once real mail goes in
- **Why:** The free plan suspends the database for the rest of the month when its compute-hours run out, which would take the control plane down; slice one is estimated to use about three quarters of that allowance. The paid plan has no monthly minimum and is estimated at $1 to $3 a month (about $19 worst case). This spend sits outside the AWS budget guard and counts against the $50 target. Recommended by architect and chief-of-staff.
- **Decided by:** Jordan

## 2026-12-07 — Neon is paid with a capped Privacy.com card; Privacy.com is how the house agent will spend money
- **Why:** Neon's paid plan has no hard spend cap, so Jordan will pay for it with a Privacy.com virtual card that carries a limit, set by hand. The same idea generalises: Privacy.com becomes a connector, and the house agent spends through capped virtual cards, so the limit on any purchase is enforced by the card rather than by the agent behaving. Scope, ordering and the approval flow around it are open (`open-questions/approval-model.md`, `external-integrations-priority.md`, `accountant-agent.md`).
- **Decided by:** Jordan

## 2026-12-07 — Money rules: the agent creates capped cards after approval; merchant-locked card numbers may be visible to it; checks need approval per check
- **Why:** Jordan's answers on the Privacy.com direction. (1) The agent may create a card and set its limit once a parent has approved. (2) He does not mind the agent seeing the full number of a merchant-locked card, since it only works at that merchant and is capped. (3) Checks through Lob.com are not covered by a card cap, so each check needs its own approval. Privacy.com's API and plan requirements are still unchecked.
- **Decided by:** Jordan

## 2026-12-07 — A box holds card numbers; the model never sees them
- **Why:** Once the two options were explained, Jordan preferred that a payment box fetch the card number from the vault and enter it at checkout, with the agent only naming the card ("pay with the Kroger card"). Anything in a model's context can leak through a malicious email or page, and into chat history and stored run logs. This supersedes the earlier same-day point that a merchant-locked card number may be visible to the agent; the rest of that entry stands (agent creates capped cards after approval; checks need approval per check).
- **Decided by:** Jordan (chief-of-staff recommended)

## 2026-12-08 — Lambda durable functions confirmed as the run substrate
- **Why:** Jordan read the AWS Lambda durable functions docs and they are what he wants. This removes "pending a spike" as a gate on the direction. The adapter seam from the portability decision stands. Still unproven in practice: that they deploy and run under this project's service controls (nothing has been deployed yet).
- **Decided by:** Jordan

## 2026-12-08 — Scaffold the repo like bankql; reimplement Prior Art's durable-functions app, identity/permissions and XState schemas clean slate
- **Why:** bankql follows the architecture Jordan used on Prior Art, so it is the template: its rules, `packages/schema`, Prisma, TanStack Start in SPA mode, with Chakra UI and ESLint (including the durable functions plugin). From Prior Art, reimplemented rather than copied: `apps/durable-functions` (for AWS instead of Azure), the identity / IAM abstraction and permissions schema, and the XState schemas and state machines. First deliverable: a UI that runs locally with no datasets, a chat interface, and an automations interface with no automations yet. Delegated to worker `01-aws-lambda-durable-functions` (`delegations/2026-12-08-worker-scaffold-bankql-style.md`). The identity provider is still open (`open-questions/identity.md`).
- **Decided by:** Jordan

## 2026-12-08 — First scaffold pass leaves out apps/durable-functions; from Prior Art, only the packages/schemas work
- **Why:** Jordan narrowed the first pass. The bankql-style scaffold and the local UI (chat, empty automations) stay; from Prior Art, only the schema work (identity / permissions and the XState / automation schemas) is reimplemented now. The durable-functions app comes in a later pass. Narrows the scope of the previous entry; durable functions remain the confirmed run substrate.
- **Decided by:** Jordan

## 2026-12-08 — Naming rule: the earlier employer codebase is called "Prior Art"; the employer's name stays out of the repo
- **Why:** The repo will be open source. The reference codebase from Jordan's earlier job is called "Prior Art" everywhere, and neither the employer's name, the product's name, the codebase's folder name nor its local path appears in the repo. Existing strategy files were reworded on 2026-12-08, including earlier entries in this log and the stored text of sent briefs (the one case where this log was edited rather than appended to). The old wording is still in the first git commit; whether to rewrite history before any push is open (`open-questions/git-history-before-push.md`).
- **Decided by:** Jordan (relayed to chief-of-staff by worker `01-aws-lambda-durable-functions`; not yet confirmed to chief-of-staff directly)

## 2026-12-08 — Scaffold spec approved: scope names, permission grammar, event naming and member ids are fixed
- **Why:** Jordan approved `docs/superpowers/specs/2026-12-08-repo-scaffold-design.md` in the worker's session. It fixes several items from the hard-to-reverse list: scopes are self < kids < household; permissions are `verb:resource@scope`; events are named `Product.Subject.Verb` (both following Prior Art); member ids are database UUID v7s, with identity-provider ids held only in a link table. The automation definition starts as a thin trigger plus ordered actions; await, condition and retry come in a follow-up. Repo shape: Turborepo with npm workspaces, packages under `@maple/*`. Still open: the identity provider, where chat messages are stored, rung names, Parquet dataset shapes, box manifest fields.
- **Decided by:** Jordan (in the worker's session; reported to chief-of-staff by worker `01-aws-lambda-durable-functions`)

## 2026-12-08 — Rewrite git history, then push; maple is public with everything, init is a generic starter
- **Why:** The repo is open source, and the first local commit held wording the naming rule keeps out. Jordan chose to rewrite history before the first push. Per the worker: the cleaned docs became the first commit and later commits were replayed; `jordanskole/maple` (public) has `main` and `scaffold`, with PR #1 scaffold → main open; `jordanskole/init` (public) is a separate generic starter with no docs and no shared history. The local repo was converted to SHA-256 to match GitHub; the pre-rewrite history survives only in a local, git-ignored backup that is never pushed and that Jordan can delete. The strategy docs are now public.
- **Decided by:** Jordan (in the worker's session; reported to chief-of-staff by worker `01-aws-lambda-durable-functions`)
- **Resolves:** open-questions/git-history-before-push.md

## 2026-12-07 — Spend target: about $50 a month
- **Why:** Jordan's ceiling for running cost. Designs are sized to fit it, and a spend limit that pauses the project is a reliability risk to design around.
- **Decided by:** Jordan
