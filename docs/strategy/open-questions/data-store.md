---
status: open
owner: architect
opened: 2026-12-07
---
# Where does the system's data live?

**Why it matters:** The two inbox specs settle this quietly and differently: the chat spec uses one SQLite file on the home box; the connectors spec reuses hearth's hosted Postgres (Neon, which is not AWS) and file bucket. The logged decision is "built on AWS, everything infrastructure-as-code". The store also carries the family's mail-derived records and chat history, and neither spec has a backup or restore plan. Tied to `repo-home-and-hearth.md`.

**Update 2026-12-07:** hearth is being ported into this repo (see decisions.md), so its Neon store is not kept by default; the store for the ported code is chosen here, against "built on AWS" and the $50 a month spend target.

**Update 2026-12-07 (later):** Jordan wants a "fixed" core data model and schema as control-plane infrastructure (see decisions.md). "Fixed" because a Directus-style box (similar to Hygraph) with flexible models and different permissions may sit on top later; that box is not being designed now. Prior Art's pattern is the reference: one schema package that storage, UI, permissions and the model's context derive from. Related: `member-vaults.md`, `identity.md`. With architect, see `delegations/2026-12-07-architect-control-plane-design.md`.

**Architect's recommendation (2026-12-07, `docs/architecture/adr/0004-member-vaults-and-core-store.md`; not decided):** SQL, not DynamoDB. A small fixed core (household and members, agents and boxes, events, automations and runs, approvals, appointments and tasks as append-only versions, chat rooms and messages if we build chat), with a scope on every record; boxes own their raw data, which leaves room for a Directus-style box. Store: Aurora DSQL, gated by a one-day spike porting hearth's schema (Prisma on DSQL unverified); fallback RDS Postgres at about $15 a month.

**Against the $0 fixed target (architect, 2026-12-07):** the store is the one place a fixed cost could return. If hearth's schema fails the Aurora DSQL spike, RDS is about $15 a month fixed; the $0 alternative is a DynamoDB rewrite, giving up SQL. That choice would be Jordan's.

**Rule set by Jordan (2026-12-07, see decisions.md):** config lives in the database; all empirical data is Parquet on S3. Architect is restating ADR 0004 on that split: what counts as each, the awkward cases (approvals, current calendar state), and whether a database holding only config is small enough to meet $0 fixed without the Aurora DSQL question (`delegations/2026-12-07-architect-ladder-storage-portability-firecracker.md`).

**Architect's restated recommendation (2026-12-07, ADR 0004 Part 2 rewritten; not decided), replacing the SQL and Aurora DSQL recommendation above:**
- Three buckets. Config in the database (members, roles and grants, agents, boxes, task types, the model table, automation definitions, the sender list, rooms). Empirical data as Parquet on S3 (event log, run and step events, model usage, appointment and task versions, raw mail plus an index, approval requests and decisions as events). Operational state in the database beside config (pending approvals, current calendar and task state, the duplicate-event check, the daily budget total): small, mutable, read constantly, and short-lived or rebuildable from Parquet. Jordan to confirm the third bucket fits his rule.
- Chat messages are the hardest case (recent ones in the database, copied to Parquet nightly) and wait on product's platform answer.
- Store: DynamoDB. SQL-style queries move to DuckDB over Parquet, so the database is a small key-value store; $0 fixed, no Aurora DSQL spike, no RDS risk. hearth's data model carries over; its tables, Prisma and storage layer are rewritten rather than ported as is.
- New spike: DuckDB reading Parquet from S3 in a function.

**Jordan's reaction (2026-12-07):** "I like DynamoDB, but I really like Prisma." A strong preference, not a decision. Prisma has no DynamoDB connector as far as chief-of-staff knows (unverified), so the two pull apart. Sent back to architect to compare, now that the database is small and nothing is real time: Prisma on Aurora DSQL (reinstating the removed spike); Prisma on a Postgres that pauses to zero; a split (Prisma for config, DynamoDB for operational state); DynamoDB only with a typed schema-first library. See `delegations/2026-12-07-architect-store-with-prisma.md`. Still unanswered by Jordan: whether the third bucket fits his rule.

**Jordan's lean (2026-12-07, later):** Prisma on Aurora DSQL, same as chief-of-staff's. He also asked whether Prisma on SQLite (or "the rust one", taken to mean Turso's Rust rewrite or libSQL) could hold config. Added to architect's comparison as a config-only option with hot state in DynamoDB; the open point is where the file lives and how writes are coordinated on a serverless control plane. Not decided.

**Architect's re-evaluation (2026-12-07, ADR 0004 store section rewritten; not decided), which supersedes the DynamoDB recommendation above:** Prisma on Aurora DSQL, pending a one-day spike; Jordan and chief-of-staff lean the same way. First fallback DynamoDB only with a typed library; second fallback Prisma on a SQLite file in S3 for config (the only way to keep Prisma at $0 on AWS if DSQL fails). Rejected: Aurora Serverless v2 pause-to-zero (slow resume, kept awake, needs a private network), a two-store split, Neon. The spike creates throwaway AWS resources and needs Jordan's go-ahead.

**New call for Jordan from this:** should hearth's versioned appointments, tasks and people stay in SQL as the source and be copied to Parquet nightly, rather than living in Parquet first? Architect raises it because they are small and heavily linked and it keeps nearly all of hearth's storage code. It bends the "empirical data is Parquet on S3" rule rather than applying it, and is hard to reverse once records accumulate.

**Pressure-test, 2026-12-07 (Jordan asked: host Postgres with Prisma itself, or Neon still?). Chief-of-staff's view from a quick web check, not architect's; not decided:**
- Between the two, Neon. hearth already runs on it, it is plain Postgres with no DSQL-style rules, and its free plan (100 compute-hours and 1GB per project a month, scale to zero after 5 minutes) bills on time awake. Prisma Postgres's free plan is 200,000 operations a month with a hard stop when used up, which is a poor failure mode for a control plane that queries on every event; its first paid plan is $10 a month.
- Against DSQL, an outside host wins on effort and maturity and loses on the logged principles: a second vendor account and secret for every household that clones the repo, a resource outside CDK, family records held outside the household's own AWS account, and spend outside the AWS budget guard.
- Either outside host needs the "built on AWS" decision amended with a narrow exception; architect had ruled Neon out for that reason.
- Chief-of-staff's recommendation: write to standard Postgres through Prisma and treat the host as a connection string; run the DSQL spike; if DSQL passes cleanly it stays the default, and if it needs schema workarounds, Neon becomes the fallback ahead of DynamoDB or SQLite, with the decision amended.

**Host decided 2026-12-07:** see decisions.md — Prisma on Postgres, hosted on Neon for phase 1; the Aurora DSQL spike is skipped. Architect is updating ADR 0004 (`delegations/2026-12-07-architect-neon-phase-1.md`).

**Architect's follow-up on Neon (2026-12-07, ADR 0004 updated):** us-east-2 is offered; the free plan fails as an outage when its compute-hours run out (control plane down until the next month), and slice one is estimated to use about three quarters of it; the paid plan has no minimum and is estimated at $1 to $3 a month. Architect recommends the paid plan from the day real mail goes in. The Orin does not hold the database secret in slice one. A nightly export to S3 is required as the backup. Mail bodies should move out of the database to S3. Neon's terms (including on children's data) are unread.

**Neon spend guard (architect, 2026-12-07; from search results, pages not opened):** the paid plan has no hard spend cap, only email alerts at 80% and 100% of a set figure. Paid plans autoscale up to 16 compute units unless a lower maximum is set, so the real cap is a manual setting: hold the compute maximum at the smallest size (worst case then about $19 a month) and set the alert to $5 a month. Both are per household and outside the infrastructure code; the ADR now lists them as required setup steps and the setup guide must say so. The exact name and location of the maximum-size setting is unconfirmed.

**Still open here (why this file stays `open`):**
- ~~Neon free plan or paid no-minimum plan once real mail goes in.~~ Decided 2026-12-07: paid (see decisions.md).
- Does the third bucket, operational state in the database, fit Jordan's storage rule?
- Do hearth's appointments, tasks and people stay in SQL as the source with a nightly copy to Parquet, or live in Parquet first? Staying in SQL is the default path now that hearth keeps Prisma and Postgres; it should be decided before real records accumulate.
- ~~Where chat messages live.~~ Decided 2026-12-12: events in a Parquet dataset; rooms and read markers in Postgres (see decisions.md).

**Options so far (earlier, kept for the record):**
- SQLite on the Orin (chat spec).
- hearth's Neon Postgres and schema (connectors spec); conflicts with "built on AWS".
- An AWS store (RDS/Aurora are available in this project); would mean porting hearth's schema.
- Split: chat state at home, shared records in the cloud.
