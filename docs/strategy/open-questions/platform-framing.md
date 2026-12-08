---
status: open
owner: jordan
opened: 2026-12-07
---
# Is this project a platform for agents ("like Kubernetes") or a set of features?

**Why it matters:** Jordan described thinking of the whole project "almost like Kubernetes" and pointed at jarvis-net, the earlier off-grid mesh network built around his truck. The answer sets what architect designs first: an agent runtime with school mail and calendar as its first workload, or a mail and calendar feature with the runtime growing out of it. It is the hardest-to-reverse framing choice in the project.

**What jarvis-net shows (chief-of-staff's summary from a read-only pass, 2026-12-07):**
- Many small single-purpose nodes with one node in charge of network config through an API, DNS names for discovery, and a broker that gives each device a short-lived identity and an allowlist of calls for its role.
- A stated design rule: the model server is a swappable backend; tool calling and the conversation loop live in one dedicated agent tier with thin front ends on top. That tier was chosen but never built.
- No actual Kubernetes or orchestrator; everything was set up by hand over SSH, and manual per-device setup and restart problems are the recorded pain points.

**Partly resolved:** see decisions.md — 2026-12-07 The project is a set of deployable services ("boxes"), not a single app in a single place. Jordan's meaning is about deployment shape: services that can each go to AWS or to the Jetson, with hearth as one of them. Chief-of-staff's earlier reading (agents as the workloads) was narrower than that. Still open: how much shared platform to build before the first service, below. A second reference Jordan pointed at (Prior Art, an earlier codebase of his) is being read.

**What Prior Art shows (chief-of-staff's summary from a read-only pass, 2026-12-07; Jordan has not yet said which parts he wants carried over):** a TypeScript npm-workspaces monorepo with `apps/` (web front end, HTTP functions, long-running functions, a local dev tool) and `packages/` (a schemas package as the single source of truth that types, UI settings and the LLM prompt are generated from; a shared runtime package of middleware and clients; a database client). Units are connected by typed, deduplicated events with a watermark; permissions are scoped `verb:resource@scope`; each app deploys on its own when its paths change. Its chat (the model writes read-only queries and renders tiles) is the ancestor of the bankql chat Jordan named as the style reference. What it lacks, and this project needs: infrastructure-as-code, a per-service manifest, and any choice of where a unit runs (it was Azure only).

**What Prior Art's automation system shows (chief-of-staff's summary from read-only passes over `packages/schemas`, `apps/durable-functions`, `apps/web/src/domains/automations` and the wiki export, 2026-12-07):**
- Events: one registry of typed events named Product.Subject.Verb with deterministic ids; every event type is a valid trigger.
- An automation is data: a definition with immutable versions, each holding one trigger and an ordered list of typed actions from a shared action registry with scopes (self or institution).
- Each matching event creates an instance: a state machine whose snapshot is saved after every step, advanced one step at a time by a simple runner; waits cost nothing while sleeping; runs are pinned to their version.
- The same registries drive API validation, the UI pickers and (intended, never built) the LLM's context for authoring automations.
- From the wiki: private fields are marked in the schema and swapped for stable tokens before data goes to the model; the model's output is a narrow, validated format.
- What Prior Art skipped or left unfinished: conditions on event data, approval steps, retries, run history and failure reporting, most action handlers, AI authoring. The runtime leans on Azure Durable Functions; the concept model is portable.
- Candidate mapping for this project (not decided): school mail and calendar as the first event sources; agents and connectors as actions; "await approval" as an action that suspends a run until a parent replies in the family chat; automations authored by an agent in chat rather than a visual builder.

**Options so far:**
- Platform first: declared agents (role, permissions, what each can see), a broker-style identity and allowlist per agent, a swappable model backend, desired state in the repo. Slice one is the first workload.
- Feature first: build school mail and calendar with the family chat, and extract the platform once a second agent exists.
- Thin platform: fix only the contracts now (agent definition, identity and permissions, model boundary), build slice one on them, and leave scheduling and reconciliation for later. Chief-of-staff's lean.

**Not the same as** `orchestration-platform.md`, which is about how processes run on the Orin (k3s vs systemd). jarvis-net ran fine without Kubernetes itself.
