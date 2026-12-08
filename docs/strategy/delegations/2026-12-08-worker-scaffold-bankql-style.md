---
status: done
to: 01-aws-lambda-durable-functions
sent: 2026-12-08
---
# Scaffold the repo like bankql, with a local UI, a durable-functions app, identity/permissions and the XState schemas

## Brief
Brief from chief-of-staff (on Jordan's instruction, 2026-12-08): scaffold jarvis-maple-edition like bankql, with a locally running UI, a durable-functions app for AWS Lambda durable functions, identity/permissions, and the XState automation schemas.

Jordan asked for this to be done with superpowers: start with superpowers:brainstorming, then writing-plans, then execute the plan. Jordan is watching your session; take design questions and the spec approval to him directly, not to me.

### Goal
Turn this repo into the real project skeleton. It is the base every later box and automation lands on, so the layout and the schema shapes matter more than feature depth.

### What to build
1. Scaffold the repo like bankql (a sibling local repo; path given in the message as sent; it follows the architecture Jordan used on Prior Art): its rules, `packages/schema`, Prisma, and TanStack Start in SPA mode. Follow bankql's conventions unless a logged decision here says otherwise.
2. Reimplement three things from Prior Art, clean slate. Prior Art's local path and its sibling wiki folder were given in the message as sent (removed here under the 2026-12-08 naming rule):
   - `apps/durable-functions`, but for AWS Lambda durable functions instead of Azure.
   - The identity / IAM abstraction and the permissions schema.
   - The XState schemas and state machines (see also `apps/web/src/domains/automations` and `packages/schemas`).
3. Tooling Jordan named: Chakra UI skills, the TanStack CLI, the AWS durable functions libraries including the ESLint plugin, and ESLint in general with reasonable defaults.

### Done means
A UI that runs locally with:
- no datasets,
- a chat interface,
- an automations interface with no automations (no actions or triggers defined yet).

### Context to read first (short, in this repo)
- `docs/strategy/vision.md`, `docs/strategy/decisions.md`, `CLAUDE.md`.
- `docs/architecture/adr/0001-state-machine-layer.md` (definition format compiled to XState v5; the portability seam), `0002` (box contract), `0003` (identity and permissions), `0004` (vaults and core store). These are architect's proposals, mostly unconfirmed by Jordan; where Prior Art's shape and an ADR disagree, raise it with Jordan rather than picking silently.

### Constraints
- Decided: XState for the state-machine layer; Lambda durable functions as the run substrate, kept behind an adapter so nothing else imports the durable SDK directly; Prisma on standard Postgres with the host as a connection string in config (Neon in phase 1); config in the database, empirical data as Parquet on S3; Strands + Ergo for agents.
- Not decided: the identity provider (architect proposes Cognito; Prior Art used Auth0). Keep the provider behind the abstraction and use a local dev stand-in; do not wire a real provider.
- Local only. Do not create, deploy or change anything in AWS or in Neon (a Neon MCP server with destructive tools is connected; do not use it). If the build needs a database, use a local Postgres and ask Jordan before anything else. AWS facts if you need them for config defaults: the CLI profile named in `CLAUDE.md`, Region `us-east-2`, Ergo is `us.amazon.ergo-1.0`.
- Clean slate means reimplement, not copy. Prior Art is a former employer's codebase and this repo will be open source: no copied files, no customer, tenant or host names, and do not open `.env` or credential files in bankql or Prior Art. Treat both as read-only.
- No secrets in git. Keep the kids' names and birthdates out of the repo.
- This directory is not a git repository yet. Agree with Jordan on `git init` and a first commit of the current state before you change anything, so the scaffold is reviewable and reversible.
- Existing code here (`src/agent.ts`, anything ported from hearth): do not delete or move it without Jordan's say-so.
- Do not edit `docs/strategy/` (mine) or `docs/architecture/` (architect's). Your spec and plan go where superpowers puts them (`docs/superpowers/`).

### What to send back to me (chief-of-staff)
A short summary when the spec is approved, and another when the work is done: what was built, where you departed from bankql, Prior Art or the ADRs and why, choices that would be hard to change later (event naming, permission grammar and scope names, member ids, definition format), open risks, and file paths. Please do not paste code, logs or full documents.

### Scope change sent 2026-12-08 (Jordan)
Leave `apps/durable-functions` out of this first pass: no app, runner or durable adapter. From Prior Art, reimplement only the `packages/schemas` work (identity / permissions schema and the XState / automation schemas) into this repo's `packages/schema`. Chief-of-staff's reading, for the worker to confirm with Jordan: the durable functions libraries and their ESLint plugin wait for the pass that adds the app. Scaffold, done criteria, constraints and superpowers flow unchanged. Asked for an acknowledgement, since no spec had appeared in `docs/superpowers/specs/`.

## Result
- 2026-12-08: worker acknowledged both the brief and the scope change (durable-functions app, runner and adapter out of this pass). Brainstorming under way with Jordan; spec to land at `docs/superpowers/specs/2026-12-08-repo-scaffold-design.md`.
- 2026-12-08 (later): git initialised on Jordan's OK (main, one local commit, nothing pushed). Worker relayed Jordan's "Prior Art" naming rule. Spec drafted at the path above, awaiting Jordan's approval.
- 2026-12-08 (spec approved by Jordan, per worker; plan being written):
  - Shape: Turborepo with npm workspaces, scope `@maple/*`; `apps/web` (TanStack Start SPA, Chakra v3, domain folders); `packages/schema` (identity, permissions, automations, chat); `packages/identity` (provider interface plus a dev stand-in with placeholder members); `packages/prisma` (Prisma 7 on a local Docker Postgres).
  - Fixed in the spec and hard to change later: scopes self < kids < household; grammar `verb:resource@scope`; event names `Product.Subject.Verb`; member ids are database UUID v7s with provider ids only in an IdentityLink table; the config shape.
  - Automation format: a thin trigger plus ordered actions; await, condition and retry in a follow-up (Jordan has his own stubs). UI: empty list plus a React Flow canvas with empty pickers.
  - Chat: one conversation, no rooms, no replies yet; no message table (storage still open in ADR 0004).
  - Versions: TypeScript 6.0, Prisma 7.10.
  - Out of this pass: durable-functions app and SDK, an API app, any real identity provider, infra, agent replies.
- 2026-12-08 (done, per worker): on branch `scaffold`, 15 commits, not merged, nothing pushed. Worker reports the local UI meets the done criteria, and lint, typecheck, 57 tests and build pass from a clean install; an independent review's four important findings were fixed and eight minor ones deferred.
  - Built: `packages/schema` (scopes, permission catalog, roles, placeholder members, empty event and action registries, automation config validation, XState v5 machine factory, chat message shape); `packages/identity` (provider interface, localStorage dev stand-in); `packages/prisma` (Prisma 7.10, Docker Postgres 18, migration and seed); `apps/web` (TanStack Start SPA, Chakra v3, Tabler icons).
  - UI: dev sign-in (Parent A/B, Kid 1 to 3); chat is one in-memory conversation with no replies; automations is an empty list plus a canvas with empty pickers, visible to parents only.
  - Departures: Postgres 18 instead of 17 so the database generates UUID v7 ids; identity provider created only in the browser; no durable-functions app, API app or real provider, as scoped.
  - Also fixed: action types are lowerCamelCase; config is `{ trigger: { eventType }, actions: [{ order, action: { type, ...params } }] }`.
  - Open risks: the phase-1 Neon database must run Postgres 18 or later; the first commit still holds the old wording; Jordan wants two public remotes (`jordanskole/maple` long-term, `jordanskole/init` starter), both empty, nothing pushed.
  - Paths: `docs/superpowers/specs/2026-12-08-repo-scaffold-design.md`, `docs/superpowers/plans/2026-12-08-repo-scaffold.md`, `.claude/rules/start-here.md`, `README.md`.
