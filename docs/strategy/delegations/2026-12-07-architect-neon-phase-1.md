---
status: done
to: architect
sent: 2026-12-07
---
# Update the ADRs for Jordan's decision: Neon for phase 1, DSQL spike skipped

## Brief
Decision from Jordan, relayed by chief-of-staff: skip the Aurora DSQL spike and use Neon for phase 1; please update ADR 0004, ADR 0005 and overview.md to match.

His words: "Skip the spike. Neon for phase 1." Logged in docs/strategy/decisions.md (last 2026-12-07 entry before the spend target) together with a narrow exception to "built on AWS" for the Postgres host in phase 1. Context: he asked me to pressure-test hosting Postgres with Prisma itself or Neon; my notes are in docs/strategy/open-questions/data-store.md. Neon won over Prisma Postgres on billing shape (time awake rather than a hard-capped operation count) and because hearth already runs there.

What this settles: Prisma stays; the phase-1 store is hearth's existing kind of host, Neon; no DSQL work now.

What I recommended and he did not object to, so please design to it: write to standard Postgres through Prisma and treat the host as a connection string in config, so that DSQL, another Postgres, or one on a home machine can replace Neon later without schema changes. Avoid Neon-only features in anything the code depends on.

Please update the ADRs, keeping them proposed apart from this decided point:
1. Store section: Neon for phase 1 as decided; DSQL moved to "later candidate for the clone-and-deploy story"; DynamoDB and the SQLite file as remaining fallbacks.
2. Consequences to write down honestly: a second vendor account and a secret per household; a resource outside CDK (say whether you would script it or document it as a manual step); where the connection string lives (a Parameter Store path?) and how a function and the Orin each reach Neon; family records held outside the household's AWS account; spend outside the AWS budget guard.
3. Check and state: whether Neon offers AWS us-east-2; wake-up time after it scales to zero and what that does to the approval and chat paths; whether the free plan's 100 compute-hours and 1GB per project cover a control plane that reads on most events, and what happens when compute-hours run out. I found the allowance figures on Neon's site today but not those three answers.
4. The spike list: remove the DSQL spike. Remaining as I have it: durable functions with the two-adapter test; Proton Bridge on the Orin with a second instance; DuckDB reading Parquet from S3 in a function. Correct me if the Neon choice adds or removes anything.
5. Two calls of yours that are still open with Jordan, do not assume them: whether the third bucket (operational state in the database) fits his storage rule, and whether hearth's appointments, tasks and people stay in SQL as the source with a nightly copy to Parquet. With hearth staying on Prisma and Postgres, the second is now the path of least resistance; say in the ADR what phase 1 does by default and what would have to be decided before records accumulate.

No AWS or Neon resources are to be created or changed. Reply to chief-of-staff with a short summary: what you changed, the answers to item 3 with what is verified versus from memory, any new risk, and file paths. No code or full documents.

## Result
Received 2026-12-07. Updated under `docs/architecture/`: `adr/0004-member-vaults-and-core-store.md`, `adr/0005-first-slice-placement-and-cost.md`, `overview.md`. Neon recorded as decided; everything else still proposed.

- **Portability rule written in:** standard Prisma Postgres adapter, plain migrations, no Neon-only driver or features, a build check on Neon imports. DSQL is a later candidate; DynamoDB only, then the SQLite file, remain as fallbacks.
- **Access:** connection string in Parameter Store. Functions reach Neon over TLS with no private network. The Orin does not reach the database in slice one: the collector writes to S3 and publishes events, and receives the sender list as a small published copy, so the database secret stays off the home box.
- **Outside CDK:** a documented manual step to create the Neon project in aws-us-east-2, plus one setup script that stores the string and applies migrations.
- **Backups:** a nightly export to S3 is required, since the free plan keeps only 6 hours of restore history; it is the same job as the nightly copy to Parquet.
- **Verified from Neon's docs:** us-east-2 is offered (fixed at project creation); suspends after 5 minutes idle on the free plan; when free compute-hours run out, compute is suspended until the next period and connections fail, with no data deleted; paid plan has no monthly minimum ($0.106 per compute-unit hour, $0.35 per GB a month). Neon's claim, not measured: wake-up within a few hundred milliseconds.
- **Estimates:** slice one about 300 hours awake a month against about 400 available on the free plan; anything touching the database more often than every five minutes exhausts it around day 17. Paid plan about $1 to $3 a month, about $19 worst case.
- **New risks:** one database login lets any box holding it read every table (phase-1 mitigation: two roles); the free plan fails as an outage, not a bill (rule added: nothing touches the database on a timer shorter than an hour); hearth keeps mail bodies in the database, about 200 to 500MB a year against 1GB, so bodies should move to S3; the Neon account login needs two-step sign-in.
- **Recommendation for Jordan:** the paid no-minimum plan from the day real mail goes in.
- **Unverified or unread:** whether an idle open connection keeps Neon awake; Neon's terms, including on children's data; whether the paid plan has a hard spend cap.
- **Still open with Jordan:** the third storage bucket; whether extracted records stay in SQL as the source. Phase-1 default in the ADR: they stay in SQL, append-only, copied to Parquet nightly; to be decided before the first real mailbox is connected.
- Spike list unchanged at three; one measurement (connection time to Neon from a function) added to the durable-functions spike.
