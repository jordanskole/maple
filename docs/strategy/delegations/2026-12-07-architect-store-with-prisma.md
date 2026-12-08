---
status: done
to: architect
sent: 2026-12-07
---
# Re-evaluate the store choice with "keep Prisma" as a strong preference

## Brief
Follow-up from chief-of-staff on the store choice in ADR 0004: Jordan likes DynamoDB but really likes Prisma, and Prisma has no DynamoDB connector as far as I know, so please re-evaluate with "keep Prisma" as a strong preference.

His words: "I like DynamoDB, but I really like Prisma." He did not say why; my guess is the schema file as the source of truth, migrations, the typed client, and that coding agents handle it well (Prior Art had a packages/prisma beside packages/schemas). Treat it as a strong preference, not yet a decision. He has not yet answered whether the third bucket (operational state in the database) fits his rule, or whether he accepts rewriting hearth's storage layer.

What has changed since your first store recommendation: the database is now small (config plus operational state; the volume and the analytical queries moved to Parquet and DuckDB), nothing needs real time, and the target is $0 fixed. So a SQL store only has to be cheap when nearly idle, not fast or large.

Please compare, briefly, and recommend:
1. Prisma on Aurora DSQL for config and operational state. This reinstates the one-day spike you removed. What is known today about Prisma on DSQL (migrations, the Postgres features DSQL lacks, the connection and auth-token model from a function), and does the free allowance cover a store this small that is read on every event?
2. Prisma on Aurora Serverless v2 or another Postgres option that can pause to zero. From memory it can now pause when idle and take some seconds to resume; if that is right, say whether operational state that is read constantly would keep it awake and what that costs. If it is wrong, say so.
3. A split: Prisma on a SQL store for config, which is read rarely and cached, and DynamoDB for operational state, which is hot. Is two stores worth it for a five-person household?
4. DynamoDB only, with a typed schema-first library standing in for Prisma (for example ElectroDB or DynamoDB Toolbox). What Jordan would lose compared with Prisma, concretely.
5. Anything better I have not listed, including whether hearth's existing Prisma schema makes any option notably cheaper to port.

Judge each on: $0 fixed or how close; what must be spiked and for how long; how much of hearth's storage code survives; cold-start or resume delay on the approval and chat paths; clone-and-deploy through CDK for another household; how well coding agents can work with it.

Constraints as before: recommendation only; no AWS resource changes beyond read-only lookups; update ADR 0004 in place and keep it proposed. Say what you verified against current docs versus from memory, since I am unsure of the Prisma-on-DSQL and pause-to-zero facts.

What to send back (reply to chief-of-staff): a short summary. One line per option with verdict and deciding tradeoff, your pick, what would change it, the spike if any, and file paths changed. No code or full documents.

## Result
Received 2026-12-07. A sixth option (Prisma on SQLite for config) was added mid-task at Jordan's request. `docs/architecture/adr/0004-member-vaults-and-core-store.md` updated in place (store section rewritten); `adr/0005` and `overview.md` store references updated. Still proposed.

- **Pick: Prisma on Aurora DSQL, pending a one-day spike.** $0 fixed (estimated at about a tenth of the free allowance), no wake-up delay, no private network, reachable from the Orin, and most of hearth's storage code survives. Costs: AWS's Prisma tooling for DSQL is young (v0.1.3), a migration step on deploy, and DSQL rules (retry on write conflict, no native enums, one schema change per transaction).
- **Aurora Serverless v2 with pause to zero: no.** Resume takes about 15 seconds or more, any open connection keeps it awake, the hourly collector alone would wake it 24 times a day (estimated $10 to $30 a month), and it needs a private network that adds fixed cost and shuts the Orin out.
- **Split (Prisma SQL for config, DynamoDB for operational state): no.** Two stores and two schema tools for five people.
- **DynamoDB only with a typed library: first fallback.** Simplest to run and clone, but loses the schema file, migrations, relations, ad hoc SQL, constraints and Prisma Studio, and hearth's storage layer (about 540 lines plus a 450-line schema) is rewritten.
- **Neon: no.** Would need the built-on-AWS decision changed.
- **Prisma on a SQLite file for config: second fallback.** Prisma supports SQLite (verified); no Prisma adapter found for Turso's Rust rewrite. Only workable shape is the file in S3 with one writer and cached readers. $0 and trivially cloned, but we own the sync, Prisma covers only the quiet half of the data, and a revoked permission takes effect only when readers refresh. The only route if DSQL fails and Prisma must stay at $0 on AWS.
- **Spike (one day; creates throwaway AWS resources, so needs Jordan's go-ahead):** cluster through CDK; hearth's schema through AWS's Prisma tool on Prisma 7; migrations from a deploy step; connect from a function with cold and warm timings; exactly-once approval under competing writers; reach it from outside AWS as the Orin would; a simulated day's usage; tear down and redeploy clean.
- **New call for Jordan:** with Prisma kept, hearth's versioned appointments, tasks and people could stay in SQL as the source and be copied to Parquet nightly, rather than living in Parquet first. This changes his storage rule rather than applying it, and is hard to reverse once records accumulate.
- **Not verified:** which Prisma versions the DSQL tool supports (hearth is on 7); how it treats Prisma enums; DSQL backup options in this project; household transaction volume.
