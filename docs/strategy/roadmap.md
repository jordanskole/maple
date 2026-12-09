# Roadmap

History lives in `decisions.md` and `delegations/`; this file says only where things stand and what is next. Rewritten 2026-12-08 after the scaffold, runner, CI and Matrix passes merged.

## Now

**Built and merged (2026-12-08)**
- **Scaffold** (PR #1): repo laid out like bankql; `@maple/schema` as the source of truth (scopes, permissions, event and action registries, automation config, XState factory); dev identity stand-in; Prisma on Postgres 18; `apps/web` with a placeholder chat and an empty automations screen.
- **Automation runner** (PR #2): Lambda durable functions behind the run-context and run-control seam, a one-to-one port of Prior Art's runner with `wait` only. Every pass-list item in ADR 0001 passed in the project. Stacks are deployed and kept; the timer is disabled. Detail: `delegations/2026-12-08-worker-durable-functions-app.md`.
- **CI** (PR #4): the `checks` job on every PR and push to `main`, plus an advisory AI review comment.
- **Matrix homeserver, first pass** (PR #5): continuwuity on the Orin, home network only, with Jordan's account and two test accounts. All five pass-list items passed. Detail: `delegations/2026-12-08-worker-matrix-on-orin.md`; design in `docs/architecture/adr/0008-family-chat-on-matrix.md` (proposed).

**With Jordan**
- Make `checks` a required check on `main`; decide the Node version pin (24 pinned, 26 on his machine).
- On the Orin: restart the Matrix service so its latest config applies; move its data to the NVMe drive (stop the service first).
- Neon, by hand, before real mail goes in: read the terms, turn on two-step sign-in, set the compute maximum to the smallest size and a spending alert so the capped card is not the first thing to trip. (The paid no-minimum plan and the capped card are decided and in place; see decisions.md.) A nightly export of the database to S3 must be running before real mail goes in; it is not built yet and belongs with the next runner pass.
- Choose the identity provider (`open-questions/identity.md`). Matrix sign-in for the rest of the family depends on it.
- Confirm or change: events stored as JSON in S3 against the Parquet rule; the third storage bucket and whether hearth's appointments, tasks and people stay in SQL (`open-questions/data-store.md`); the model ladder (`open-questions/model-ladder.md`); what he had in mind for Firecracker (`open-questions/firecracker.md`); whether a spend limit is set on the AWS project (`open-questions/spend-limit-behaviour.md`).
- Whether to brief product: agent naming (`open-questions/agent-hatching.md`), how approval reads in the chat, how a small child signs in.
- Optional: delete the local backup of the pre-rewrite git history (never push from it).

**Next passes to brief (chief-of-staff's proposed order; not decided)**
1. Runner: await with callback and timeout (the approval step), condition and retry; a trigger that lets Neon sleep instead of the 10-minute timer; the open risks in the runner's delegation file.
2. The appservice that joins chat to the runner: a room message becomes a typed event, and an approval tap resumes a waiting run (ADR 0008).
3. Matrix hardening before any other real family account: TLS or delegated sign-in; backups to S3; archiving room events to our store.
4. The real chat screen in `apps/web` on the Matrix SDK, replacing the dev page and the placeholder chat.

**Standing rules**
- The repo is public (`jordanskole/maple`). Nothing private goes in tracked files: no domain, hostnames, account ids, profile names, local paths, real family names or network details of the home.
- The earlier employer codebase is only ever "Prior Art".
- Sessions work in their own git worktrees; PRs get CI and autonomous PR care; Jordan merges.
- No by-hand account setup (Twilio registration, new Proton or Apple accounts) until the slice-one design is agreed.

## Next
- **First slice: school mail and calendar onto Skylight, through the family chat** (decided 2026-12-07). Needs, beyond the passes above: the mail collector, the extractor and the calendar writer. Two spikes gate it and have not been run (each needs a worker session Jordan starts): Proton Bridge headless on the Orin, including a second instance for the second parent; and DuckDB reading Parquet from S3 in a function. Earlier reviews of the original specs: `docs/product/family-agent-chat-spec-review.md`, `docs/architecture/reviews/2026-12-07-family-agent-chat-specs.md`.
- Resolve `open-questions/local-vs-cloud-split.md` and `orchestration-platform.md` (architect). The Orin side of `iac-tool.md` is still open; the first Orin box now exists as a working example.
- Resolve `open-questions/approval-model.md` (product) before any texting, sends or store carts.
- Decide when and how chat is reachable away from home: the small AWS host in ADR 0008, or another route (`open-questions/chat-interface.md`).
- Order the remaining connectors: `open-questions/external-integrations-priority.md` (product).
- Still unconfirmed from the hard-to-reverse list: rung names, Parquet dataset shapes, the three-bucket storage rule, box manifest fields. Also to check: model terms for under-18 use; a half-day comparison for the mid rung.

## Later
- Kid agents and trip planning.
- Privacy.com connector: capped virtual cards as the way the house agent spends money; before any connector that buys something.
- Groceries (Kroger first), Twilio texting, voice.
- Accountant agent (`open-questions/accountant-agent.md`).
- Siri → SSH bridge.
- Mail scanning; in-house devices (monitors, cameras).
