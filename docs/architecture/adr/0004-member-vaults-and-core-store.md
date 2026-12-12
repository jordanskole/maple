# ADR 0004: Member vaults, the core schema, and where data lives

- **Status:** proposed, except the phase-1 database host, which Jordan decided on 2026-12-07 (Neon). Revised four times that day.
- **Answers:** `open-questions/member-vaults.md`, `open-questions/data-store.md`
- **Related:** ADR 0003 (scopes), ADR 0002 (box `needs`), ADR 0001 (run state)

**What changed in this revision:** Jordan decided: "Skip the spike. Neon for phase 1." Prisma stays, the phase-1 database is Postgres hosted on Neon, and no Aurora DSQL work happens now. The decision is logged in `docs/strategy/decisions.md` with a narrow exception to "built on AWS" for the Postgres host. This revision records the decision, its consequences, and the rules that keep the host replaceable. Everything else in this ADR is still proposed. Part 1 (vaults) is unchanged apart from one new secret.

**History of this choice:** SQL on Aurora DSQL; then DynamoDB once the storage rule moved the volume to Parquet; then Prisma on Aurora DSQL pending a spike, because of the Prisma preference; now Prisma on Neon, decided. I had ruled Neon out as not AWS. Jordan chose the faster path and amended that decision.

## Part 1: Vaults

### What Azure Key Vault maps to

Key Vault holds three things. AWS splits them:

| Key Vault holds | AWS service | Cost |
| --- | --- | --- |
| Secrets | **Secrets Manager**, or **Systems Manager Parameter Store** (SecureString) | Secrets Manager: $0.40 per secret per month plus a small per-call charge. Parameter Store standard: no charge. |
| Keys | **KMS** | $1 per customer-managed key per month. AWS-managed keys: no charge. |
| Certificates | **Certificate Manager** | Public certificates: no charge. |

Prices are from memory. Check before relying on them.

### Options considered

| Option | Verdict | Tradeoff |
| --- | --- | --- |
| **A. A vault is a per-member path of secrets. Credentials only. Records live in the data stores under scopes.** | **Recommend** | Costs nothing with Parameter Store. A kid's vault exists as a path from day one and is empty until a kid has a credential. Parent access is a permission, not AWS policy. |
| B. A per-member KMS key plus per-member secrets | Defer | Real cryptographic separation between members. $1 per member per month, for a threat that path-scoped policies already cover. |
| C. Records in the vault too | No | Secrets stores are for small values. |
| D. Each person gets their own AWS identity to open their own vault | No | Heavy, and `CLAUDE.md` says not to assign roles to team members. |

### Recommendation

- **What goes in a vault:** connector credentials and tokens only. For slice one that is the Proton Bridge mailbox login for each parent, the calendar credential, and in the house path the database connection string (Part 2).
- **Shape:** `/<household>/members/<member-id>/<connector>/...`, plus `/<household>/house/...` for the house agent's own accounts.
- **Service:** Parameter Store SecureString. Move a secret to Secrets Manager only when it needs automatic rotation.
- **Who can read:** boxes, never people and never models. A box's role is limited to the paths its manifest names. One Bridge and collector per parent (ADR 0005) reads exactly one member's path.
- **Parent-over-kid:** `manage:vault@kids` in the permission model (ADR 0003). A parent connects or disconnects a kid's accounts through the app; nobody is shown a stored secret.
- **Cost per member:** nothing now. About $1 a month each if we later add per-member keys.

Is a vault per member the right shape? Yes, as a boundary for credentials. Not for personal records; scopes on records do that job.

## Part 2: Config in the database, empirical data in Parquet on S3

### The rule, and a third bucket it needs

Jordan's rule has two buckets. Working through the system, a third kind of data shows up that fits neither cleanly: small, mutable, read on almost every request, and either short-lived or rebuildable from the Parquet record. I recommend naming it and keeping it in the database beside config. Jordan to confirm that this is within what he means by "config lives in the database".

| Bucket | What it is | Lives in |
| --- | --- | --- |
| **Config** | What people and agents set up. Small, changes rarely, edited in place with a version. | Database |
| **Empirical data** | What happened. Append-only, grows without limit, analysed after the fact. | Parquet on S3 |
| **Operational state** | What is in flight right now. Small, mutable, needs a fast and exact read. Short-lived, or a projection that can be rebuilt from the Parquet record. | Database |

### What goes where

| Data | Bucket | Notes |
| --- | --- | --- |
| Household, members, login mapping, roles and grants | Config | |
| Agents, boxes, task types, the model table | Config | From manifests and household config |
| Automation definitions and versions, enabled flags | Config | Versions are immutable; "which version is live" is the mutable part |
| Sender list (the mail sharing rule) | Config | Changes need a parent's approval (ADR 0005) |
| Rooms and room membership | Config | If we build the chat |
| Event log | Empirical | Every event any box publishes |
| Run and step events | Empirical | Emitted by the runner; the long-term run history |
| Model usage records | Empirical | One per model call, with rung and cost |
| Extracted records: appointment and task versions, with citations | Empirical under the rule as written. **Open:** the phase-1 default keeps them in SQL as the source with a nightly copy to Parquet (see the hearth section). | hearth's append-only versions are exactly this shape |
| Raw mail and attachments | Empirical | Files on S3 as they arrived, plus a Parquet index |
| Approval requests and decisions, as events | Empirical | The audit record |
| Collector runs, Orin heartbeats | Empirical | |

### The awkward cases

| Case | Why it is awkward | Recommendation |
| --- | --- | --- |
| **A pending approval** | Must be found instantly, decided exactly once, and expire on time. That is a mutable row, not a file. | Operational state: one small row per pending approval, removed after it is decided or expires. The request and the decision are also written as events, and those are the record. |
| **Current calendar and task state** | "What is on the calendar now" is the latest version of each appointment. Computing that from Parquet on every chat turn is slow and wasteful. The calendar box also needs the link from our appointment to the calendar's own event id. | Operational state: a current-state row per appointment and task, written when a new version lands. It is a projection. It can be dropped and rebuilt from Parquet. |
| **Duplicate-event check** | "Have we seen this event id?" must be exact and fast. | Operational state: a key per event id that expires after a few weeks. |
| **The daily budget total** | Read and added to on every model call. | Operational state: one counter per day. The usage records behind it are empirical. |
| **Chat messages** | By nature they are empirical. But the chat screen needs the last few dozen messages in a room immediately, and new ones as they arrive. | **The hardest case.** If we build the chat: recent messages in the database as the screen's source, copied to Parquet nightly as the long-term record and for agents to query. If product picks a hosted platform, the platform holds them and we archive to Parquet. Product's answer decides. **Update 2026-12-10:** ADR 0008 (Matrix run by us) was rejected, so this is open again; the lean is our own chat, which is the "if we build the chat" case above. **Update 2026-12-12:** decided (see decisions.md): our own chat, with messages in a Parquet dataset from the start and no copy in the database. The browser's cache gives the immediate read. |
| **Run state** | Mutable and in flight. | Neither store. The durable runner holds it (ADR 0001). |
| **"Forget that"** | Parquet files are not edited in place. | Deletion is a marker event plus a rewrite of the affected files by the nightly job. Worth knowing now; not needed in slice one. |

### How Parquet on S3 works here

- **Layout:** one dataset per kind of record, partitioned by scope and date. Scope in the path lets AWS permissions fence one member's data by prefix.
- **Writing:** boxes write small batches as they go. The collector already works in hourly batches. A nightly job merges each day's small files into one. Queries read both.
- **Reading:** DuckDB, as on Prior Art. It runs in a function on AWS and on the Orin, so the read path is portable. Athena is the AWS-native alternative: no packaging, pay per query, cents at this size, but AWS only.
- **The bankql-style chat** (the model writes read-only queries) runs against Parquet through DuckDB, not against the database.
- **Permissions on model-written queries** are the hard part: a query must only see what the asking person may see. Prior Art handled this with scoped views and by replacing private fields with tokens before data reached the model. That design belongs with the chat and is not done here.

### The store for config and operational state

The database holds config and operational state only. It is small, nothing needs real time, and the target is $0 fixed. So the store has to be cheap when nearly idle, not fast or large. The access pattern is simple: fetch by id, list by household, write only if unchanged, remove expired rows, add to a counter.

#### Decided: Prisma on Postgres, hosted on Neon, for phase 1

**The portability rule.** Code writes to standard Postgres through Prisma. The host is a connection string in config. Nothing the code depends on may be Neon-only. Concretely:

- Use the standard Prisma Postgres adapter, as hearth does now. Do not use Neon's own serverless driver, its branching, its auth, its object storage or its functions.
- Migrations are plain `prisma migrate deploy`.
- Neon's pooled connection endpoint may be used, because it is only a different connection string.
- A check in the build fails if a Neon package is imported.

**Where the connection string lives.** In Parameter Store as a SecureString at `/<household>/house/postgres/url`, beside the other house secrets in Part 1. Boxes that name it in their manifest can read it; nothing else can.

**How each side reaches Neon.**

- **Functions on AWS:** over the public internet with TLS, from the same Region. No private network is needed.
- **The Orin: it does not.** In slice one the mail collector writes mail to S3 and publishes events; it never opens the database. The sender list it needs is a small copy the control plane publishes when the list changes. This keeps the database secret off the home box and keeps the Orin's rule of outbound HTTPS to AWS only. If a later Orin box needs the database, that is a new decision.

**The resource outside CDK: document it, with one script.** Creating the Neon project is a manual step in the setup guide: make the project in `aws-us-east-2`, copy the connection string. One setup script then stores the string in Parameter Store and applies the migrations. I would not automate project creation through Neon's API. It is done once per household, and automating it would add a Neon-only dependency and a Neon API key to protect.

**What I checked on Neon (2026-12-07).**

| Question | Answer | Confidence |
| --- | --- | --- |
| Is AWS `us-east-2` offered? | Yes, as `aws-us-east-2`. The Region is fixed when the project is created. | Verified, Neon docs |
| Wake-up after scaling to zero | Compute suspends after 5 minutes idle; on the free plan this cannot be changed. Neon states it reactivates "within a few hundred milliseconds". | Verified as Neon's claim; not measured from a function here |
| Effect on approval and chat | Small. A first tap after a quiet spell pays the wake-up plus a new connection, which I expect to total under a second or two. Nothing here needs real time. | Estimate |
| Free allowance | 100 compute-unit hours per project a month, which is about 400 hours awake at the smallest size; 1 GB of storage; 5 GB of data out; 6 hours of restore history. | Verified, Neon docs |
| When compute hours run out | **The database is suspended until the next billing period or an upgrade. Connections fail. No data is deleted.** | Verified, Neon docs |
| First paid plan | No monthly minimum. $0.106 per compute-unit hour, $0.35 per GB a month. | Verified, Neon docs |

**Does the free allowance cover a control plane that reads on most events?** Probably, but not by a wide margin, and the failure is an outage.

- A month has about 730 hours. The allowance is about 400 hours awake. So the database must be asleep for nearly half of every month.
- Each burst of activity costs the active time plus the 5 idle minutes before it suspends.
- My estimate for slice one: the hourly collector, 10 to 30 emails and about 50 chat turns a day, if they never overlap, come to roughly 100 wake-ups and 10 hours awake a day. That is about 300 hours a month, inside the allowance but using most of it. Overlap will bring it down.
- **Anything that touches the database more often than every five minutes keeps it awake all month and exhausts the allowance around day 17.** After that the control plane is down until the month turns. Heartbeats, polling loops and health checks must not touch the database. Orin heartbeats already go to Parquet.

**Decided (Jordan, 2026-12-07): Neon's paid plan with no minimum, once real mail goes in.** Until then the free plan is fine for development. Expected cost is $1 to $3 a month at my estimate. It trades a possible two-week outage for a few dollars.

**How this spend is watched.** It is outside the AWS budget guard, and **Neon has no hard spend cap: its spending limit only sends alerts**, at 80% and 100% of a figure you set. So the real cap has to be the compute size.

- **Set the compute's maximum size to the smallest setting (0.25 units) when the project moves to the paid plan.** That holds the worst case, awake all month, at about $19. This is the one setting that matters. Left at the paid plan's ceiling of 16 units, a runaway month could in theory reach four figures.
- **Set Neon's spending alert to $5 a month.** It is checked about every 15 minutes and emails the account's admins.
- **The hard cap is the limit on the card that pays Neon (Jordan, 2026-12-07): a Privacy.com virtual card with a limit he sets by hand.** The smallest compute maximum and the $5 alert stay as required steps, so the card is not the first thing to trip. If a charge is declined, Neon may suspend the project, which would be an outage again; I have not verified what Neon does on a failed payment. The setup guide should say to leave headroom in the limit, well above the $19 worst case.
- Both are manual steps in the setup guide, next to creating the project. They are per household and outside the infrastructure code, so a clone can miss them. The guide should say so in plain words.
- The rule above still applies: nothing touches the database on a timer shorter than an hour. On the paid plan breaking it costs about $19 a month, not an outage.
- A monthly look at the Neon bill belongs with the monthly look at AWS spend.

**Consequences accepted with the decision, written down plainly.**

- **A second vendor account and a secret per household.** Anyone cloning the repo needs a Neon account as well as an AWS project. The Neon login itself needs a strong password and two-step sign-in; it is a door to the family's records.
- **A resource outside the infrastructure code**, handled as above.
- **Family records held outside the household's AWS project.** Whatever is in the database sits with Neon. What that includes depends on the open question below; under the phase-1 default it includes the extracted appointments, tasks, people and review questions. Raw mail and attachments stay in S3. I have not read Neon's terms, including on data about children.
- **Spend outside the AWS budget guard.** The daily dollar budget in the runner (ADR 0006) does not see Neon. On the free plan nothing can be spent. On the paid plan Neon offers alerts but no hard cap, so the cap is the compute size limit we set: about $19 a month at the smallest size, plus storage.
- **One database login is weaker than per-box AWS permissions.** With DynamoDB each box's role could be limited to its own records. With one connection string, every box that holds it can read every table. **This is a new risk.** For phase 1: one role that owns the schema and runs migrations, and one application role that cannot change it. Per-box Postgres roles are standard Postgres and can come later.
- **Storage will outgrow 1 GB if mail bodies stay in the database.** hearth keeps message bodies in its mail table. At 10 to 30 emails a day I estimate 200 to 500 MB a year. Moving bodies to S3, as the storage rule already says, removes the problem.

**Later candidates and fallbacks.**

- **Aurora DSQL: later candidate, for the clone-and-deploy story.** It would put the database back inside the AWS project and the infrastructure code, with IAM sign-in and no second vendor. The analysis in option 1 below stands, and the portability rule is what keeps that door open. The known gap is that DSQL lacks native enums, which hearth's schema uses, so a move would not be free of schema work.
- **DynamoDB only (option 4) and the SQLite file in S3 (option 6): remaining fallbacks**, in that order, if Postgres through Prisma has to be abandoned.

#### The comparison that preceded the decision

The verdicts in this table are what I recommended before Jordan decided. They are kept as the record. Option 5 is the one he chose.

| Option | Verdict | Deciding tradeoff |
| --- | --- | --- |
| **1. Prisma on Aurora DSQL** | **Recommend, subject to a one-day spike** | $0 fixed, no network setup, Prisma kept, and most of hearth's storage code survives. The cost is a spike and some DSQL-specific rules. |
| 2. Prisma on Aurora Serverless v2, pausing to zero | No | Not $0 in practice, 15 to 30 seconds to wake on the approval and chat paths, and it needs a private network that brings its own fixed cost. |
| 3. Prisma on SQL for config, DynamoDB for operational state | No | Two stores, two schema tools and two backup stories for a five-person household. Nothing in the operational state needs DynamoDB. |
| **4. DynamoDB only, with ElectroDB or DynamoDB Toolbox** | **Fallback if the spike fails** | Simplest to run and to clone. Loses Prisma and rewrites hearth's storage layer. |
| 5. Keep hearth on Neon | No (my verdict then). **Chosen by Jordan for phase 1.** | Needed the "built on AWS" decision changed, which Jordan did, narrowly. |
| 6. Prisma on a SQLite file for config, DynamoDB for operational state | No as the pick. **Second fallback**, if the spike fails and Prisma must stay. | $0 and no DSQL, but we write and own the file's sync and write coordination, and Prisma then covers only the quieter half of the data. |

#### 1. Prisma on Aurora DSQL

What is known today:

- **AWS publishes Prisma tooling for DSQL** (announced February 2026): a package that checks a Prisma schema for DSQL compatibility and rewrites the migrations Prisma generates into a form DSQL accepts. It is at version 0.1.x, so it is young.
- **Runtime:** the standard Prisma Postgres adapter over AWS's DSQL connector for node-postgres, which signs in with the function's IAM role. hearth already uses the same adapter (Prisma 7), so its client code is close to what DSQL needs.
- **Migrations:** `prisma migrate deploy` works with Prisma's advisory lock turned off, because DSQL has no advisory locks. DSQL allows one schema change per transaction, so the tool splits each migration. A migration that fails halfway stays half applied; there is no rollback of the earlier statements.
- **Postgres features DSQL has now:** foreign keys (including the `Restrict` rule hearth uses), identity columns in place of serial ids, and JSON columns. These were gaps a year ago.
- **Postgres features DSQL lacks:** custom types, so Prisma enums cannot be native database enums; triggers; temporary tables; advisory locks. A transaction can change at most 3,000 rows. Connections close after an hour.
- **Concurrency:** DSQL does not lock rows. Two writers to the same row both proceed and one fails at commit and must retry. The daily budget counter and "decide this approval exactly once" both depend on that retry being written and tested.
- **Network and sign-in:** a public endpoint with IAM sign-in and no private network. Functions and the Orin reach it the same way they reach any AWS service.
- **Cost:** billed by activity and storage only. The always-free allowance is 100,000 units of activity and 1 GB a month; beyond it, $8 per million units in `us-east-2`. AWS's own benchmark puts 100,000 units at about 700,000 mixed transactions. My estimate for this household is a few thousand small transactions a day, around a tenth of the allowance. **Expected cost: $0.** The spike measures it.
- **Delay:** nothing pauses, so there is no wake-up. A cold function pays for opening a connection and signing in. I expect a few hundred milliseconds; the spike measures it.

Judged on the brief's criteria:

| Criterion | Assessment |
| --- | --- |
| $0 fixed | Yes, within the free allowance by a wide margin (estimate) |
| Spike | One day (list below) |
| hearth's storage code | Most survives: the schema, the client code and the transactions. Changes: enums become checked strings unless the tool handles them, serial ids become identity columns, a retry wrapper is added. |
| Delay on approval and chat | No wake-up. Cold connection time to be measured. |
| Clone and deploy | The cluster is one resource in CDK. Migrations need a deploy step that runs `prisma migrate deploy`. One more moving part than DynamoDB tables, which CDK declares directly. |
| Coding agents | Strong. Prisma is very widely known; the schema file is one readable source of truth. The DSQL rules are few but new, so they need writing down in the repo. |

#### 2. Prisma on Aurora Serverless v2, pausing to zero

Chief-of-staff's memory is right: it can pause to zero and it takes seconds to resume. The detail is what rules it out.

- **Resume takes about 15 seconds**, and 30 seconds or more after a pause longer than a day. That delay lands on the first approval tap or chat message after a quiet spell.
- **It pauses only after at least five minutes with no connections.** Any open connection keeps it awake. A function that holds a Prisma connection between calls prevents pausing.
- **Would constant reads keep it awake?** Yes. The hourly collector alone wakes it 24 times a day, and each wake is billed for the resume plus at least five idle minutes. It resumes at more than the minimum size; AWS's own example shows 2 to 4 units. My estimate is $10 to $30 a month for a store read on every event. That is from memory of the unit price and is not measured.
- **It lives in a private network.** Functions would have to join that network, and then need paid endpoints or a gateway to reach Bedrock, the queues and Parameter Store. That is a fixed cost of several dollars a month per endpoint (from memory). The Orin could not reach it at all without a tunnel.
- Storage is billed while paused.

It would run hearth's schema with no changes. That is its one advantage, and it does not outweigh the rest.

#### 3. A split: Prisma for config, DynamoDB for operational state

Not worth it. The case for a split would be that operational state is too hot for the SQL store. It is not: at this size DSQL handles it inside the free allowance, and Aurora's problem is the wake-up, which a split does not fix for config reads either. A split doubles the schema tools, the backups and the things a clone has to deploy. It also puts the pending approval in one store and the member who may decide it in another.

#### 4. DynamoDB only, with a typed schema-first library

Still a sound design, and what I would recommend if Jordan's Prisma preference were mild. ElectroDB and DynamoDB Toolbox both give typed entities defined in code.

What Jordan would lose compared with Prisma, concretely:

- **One schema file as the source of truth.** Entities are defined in TypeScript, per entity, with no single file to read.
- **Migrations.** There is no migration history. A shape change is a hand-written script over existing rows.
- **Relations and joins.** No `include`. Related records are fetched in separate calls or laid out in advance to be read together, which means deciding the access patterns up front.
- **Ad hoc queries.** No SQL console to answer a question nobody planned for.
- **Database-enforced rules.** No foreign keys or unique constraints beyond the key.
- **Prisma Studio**, and the wide familiarity that makes coding agents reliable with Prisma. Agents handle these libraries less well, and single-table key design is where they make mistakes.
- **hearth's storage layer.** About 540 lines across two files and a 450-line schema, rewritten.

What it keeps over option 1: no spike of note, no migration step on deploy, built-in row expiry, and nothing young in the stack.

#### 5. Anything better?

- **Neon** is what hearth runs on today, with Prisma, and it pauses to zero with a fast resume. It is not AWS. Using it would need the "built on AWS" decision changed, and it puts a second vendor and a second set of credentials in every clone. I do not recommend it.
- **RDS for PostgreSQL** is still about $15 a month fixed. No.
- **SQLite with Prisma on the Orin** puts the core store on the less available side. No.

**Does hearth's Prisma schema make an option cheaper to port?** Yes, and it is the strongest argument for option 1. See the next section.

#### 6. Prisma on a SQLite file for config (added at Jordan's request)

Jordan asked whether Prisma has a SQLite adapter, "or the rust one", for config.

- **Prisma and SQLite: yes.** SQLite is a built-in provider. Prisma 7 maintains two adapters for it: one for better-sqlite3 and one for libSQL, the SQLite fork behind Turso.
- **"The rust one":** Turso's ground-up rewrite of SQLite in Rust is in beta, and I found no Prisma adapter for it. libSQL is the one Prisma supports. Neither changes the verdict below.

This option is config only. Hot operational state has to live elsewhere (DynamoDB), so it is a two-store design like option 3.

Where the file could live:

| Shape | Verdict | Why |
| --- | --- | --- |
| **The file in S3, one writer, readers cache by version** | The only workable shape | A single config function, fed by a queue, downloads the file, applies the change, and uploads it only if nobody else has (S3 supports that check). Readers fetch the file when its version changes and keep it in memory. Config changes a handful of times a day, so this is enough. |
| The file on EFS, mounted into functions | No | Needs a private network, with the same fixed-cost problem as option 2, and SQLite's locking over a network file system is a known risk. |
| A libSQL server on the Orin | No | Puts config on the less available side. |
| Hosted Turso | No | Not AWS; needs the "built on AWS" decision changed. |

Judged on the same criteria, for the S3 shape:

| Criterion | Assessment |
| --- | --- |
| $0 fixed | Yes |
| Spike | Half a day: the adapter's native module in an ARM64 function, the write-if-unchanged upload, a reader picking up a new version |
| hearth's storage code | Little survives. hearth's models are records and review questions, not config, so they would not be in this file. They go to Parquet and DynamoDB as in option 4. |
| Delay on approval and chat | A cold function downloads a small file: tens of milliseconds. A reader can act on config that is a few seconds old. |
| Clone and deploy | Very good. A bucket and a seed file. Backup is S3 versioning. The same file opens on a laptop and on the Orin. |
| Coding agents | Good for the Prisma half. The sync layer is ours, so agents have nothing to lean on there. |

What it buys is real: $0, Prisma kept for config, no dependence on a young service, and the easiest backup of any option.

Why it is not the pick:

- **We would own the sync.** One writer, a version check, cache refresh, and what a reader does with a stale copy. Each is small. Together they are the same kind of thing as writing our own runner, which this design has avoided twice.
- **Prisma lands on the wrong half.** Config is the small, quiet part. The parts that are worked on most, the pending approvals and hearth's linked records, are the ones left without it.
- **It forces two stores**, with a member in one and that member's pending approval in the other, and no transaction across them.
- **Grants are config.** A parent removing a kid's permission should take effect at once. With cached copies it takes effect when each reader next checks. That is a few seconds and is solvable, but it is a security-relevant delay that option 1 does not have.

**Ranking.** Behind option 1 as the pick. Ahead of option 3: if the stores must be split, a file in S3 is cheaper and simpler than a second database service for the config half. As the fallback if the DSQL spike fails, the choice is between option 4 and this one, and it turns on how strongly Jordan wants Prisma:

- Simplest system: option 4, one store, no Prisma.
- Prisma kept at $0 on AWS: this option. With DSQL ruled out it is the only one that does that.

I would take option 4, because one store with a weaker schema tool is easier to run for years than two stores with a sync layer. That is a judgement about upkeep, and Jordan may weigh Prisma more heavily.

#### Spikes

The Aurora DSQL spike is removed. Neon adds no spike: hearth already runs Prisma 7 on Neon. One measurement is added to the durable functions spike: connect to Neon from a function, cold and warm, and time it.

### Does hearth's schema still need porting as is?

**Yes, for phase 1, nearly unchanged.** With Prisma and Postgres kept, hearth's 450-line schema, its migrations and about 540 lines of storage code carry over as they are.

**What phase 1 does by default.** This is the path of least resistance, not a decision:

| hearth today | Phase 1 default |
| --- | --- |
| Sender list, own addresses | Stay as Prisma models. They are config. |
| Review questions and answers | Stay as Prisma models, and serve as the pending approval. |
| Appointments, tasks, people as append-only versions with citations | **Stay in SQL as the source**, append-only as now. Copied to Parquet nightly. |
| Raw mail ledger | The index stays as a model. Bodies should move to S3 (see storage above). |
| Attachments | Already files in a bucket; that bucket becomes S3. |
| Collector runs | Stay as models at first; become events in Parquet when the event log exists. |

**Two things are still open with Jordan, and I am not assuming either.**

1. **Does the third bucket fit his rule?** That is, operational state living in the database beside config.
2. **Do extracted records stay in SQL as the source, with a nightly copy to Parquet, or does Parquet become the source as the rule is written?** The default above is the first. It goes further than the third bucket: these records are neither config nor short-lived. They are small, heavily linked, and exactly what the rule calls empirical.

**What has to be decided before records accumulate.** Before the first real mailbox is connected:

- Question 2 above. Once a year of family records lives in one place, moving the source of truth is a migration with a risk of loss, not a refactor.
- Whether the nightly copy to Parquet exists from day one. I recommend yes whatever the answer to question 2. It is the copy of the family's records inside the household's AWS project, it is the backup that does not depend on Neon, and it makes a later change of source possible.

### The fixed core, restated

"Fixed" now means two things every box agrees on:

1. **The config and operational records** in the table above.
2. **The shapes of the shared Parquet datasets:** events, run events, model usage, appointment and task versions.

Rules carried over from hearth and the connectors spec: append-only for empirical data; a scope on every record (`household`, or `member:<id>`); provenance on extracted records. One schemas package is the source for the database records, the Parquet shapes, API validation, permissions and the model's context, as on Prior Art.

Boxes own their raw data: the mail box owns its raw mail files and index.

### Backups

- S3 with versioning on, so an overwritten or deleted file can be recovered.
- **The database: a nightly export to S3 in the household's AWS project.** Neon's free plan keeps only 6 hours of restore history, which is not a backup. The export is the same job as the nightly copy to Parquet, plus config.
- Restore is tested once before real mail goes in: load the export into an empty Postgres and run the tests against it. That also proves the host can be replaced.

## What I would defer

- Per-member KMS keys.
- The Directus-style box.
- The permission design for model-written queries.
- Deleting from Parquet ("forget that").
- Search and embeddings over records.

## Consequences

- No database port and no spike for phase 1. hearth's storage code carries over.
- The exception to "built on AWS" brings a second vendor, a manual setup step, records outside the AWS project, spend outside the budget guard, and one shared database login. Each is described in the store section.
- Neon spend is capped by a setting a person must make by hand, not by a guard in the system.
- The free plan's failure mode is an outage, not a bill. A rule follows from it: nothing touches the database on a timer shorter than an hour.
- A nightly export to S3 becomes required, not optional.
- Two stores to reason about, with a rule for which holds what.

## Reversibility

- **The Parquet dataset shapes, the append-only rule and the scope format: hard to reverse.** They are the long-term record. Jordan to confirm.
- **The three-bucket rule: hard to reverse** once boxes are written against it.
- **Neon as the host: easy to reverse, if the portability rule is kept.** Another standard Postgres is an export, a restore and a new connection string. Aurora DSQL is more work because of enums and its write-conflict rule. DynamoDB would be a rewrite of the storage code.
- **Prisma on Postgres as the shape of the store: moderate to hard.** It is now in every box's storage code.
- **The Neon project's Region: fixed at creation.** Create it in `aws-us-east-2`.
- **Whether extracted records live in SQL or Parquet first: hard to reverse** once two years of family records are in one of them. Jordan to decide.
- **DuckDB versus Athena for reading: easy.** Same files.
- **Vault path layout: moderate.** A rename is a script.

## Verified and not verified

- **Verified against Neon's docs (2026-12-07):** `aws-us-east-2` is offered and the Region cannot be changed after creation; suspend after 5 minutes idle, not changeable on the free plan; Neon's stated wake-up of a few hundred milliseconds; the free plan's 100 compute-unit hours, 1 GB, 5 GB of data out and 6 hours of restore history; that compute is suspended and connections fail when the hours run out; the paid plan's prices and lack of a minimum.
- **Verified against Neon's docs, from search results and not the pages themselves:** the paid plan's spending limit is alert-only, at 80% and 100%, checked about every 15 minutes; paid plans autoscale up to 16 units unless a lower maximum is set. Not confirmed: the exact name and place of the maximum-size setting.
- **Verified against AWS and Prisma docs, for the comparison:** Aurora DSQL's supported and missing Postgres features, its Prisma tooling, its prices; Aurora Serverless v2 pause and resume behaviour; Prisma 7's SQLite adapters.
- **Read from hearth's source:** Prisma 7 with the standard Postgres adapter; about 20 models, many enums, serial ids, JSON columns; about 540 lines of storage code in two files.
- **Estimates of mine:** wake-ups and hours awake per day; the $1 to $3 and $19 a month figures; storage growth from mail bodies; total delay on a first tap.
- **From memory:** that an idle open connection does not keep Neon awake; the Aurora Serverless unit price; DynamoDB details; all prices in the vault table.
- **Not verified:** wake-up and connection time measured from a function in this project; Neon's terms, including on children's data; DuckDB packaged and running in a function.

## Sources

- [AWS: supported services for the new sign-up experience](https://docs.aws.amazon.com/accounts/latest/reference/supported-services-sign-up-new.html)
- [AWS: service control policies for projects](https://docs.aws.amazon.com/accounts/latest/reference/scps-and-rcps-for-projects.html)
- [AWS: Aurora DSQL launches support for Tortoise, Flyway and Prisma](https://aws.amazon.com/about-aws/whats-new/2026/02/aurora-dsql-launches-tortoise-flyway-prisma)
- [Aurora DSQL Tools for Prisma (README)](https://github.com/awslabs/aurora-dsql-orms/blob/main/node/prisma/README.md)
- [AWS blog: Prisma ORM and Aurora DSQL](https://aws.amazon.com/blogs/database/building-a-multi-region-api-with-prisma-orm-and-amazon-aurora-dsql/)
- [AWS: migrating from PostgreSQL to Aurora DSQL](https://docs.aws.amazon.com/aurora-dsql/latest/userguide/working-with-postgresql-compatibility-unsupported-features.html)
- [AWS: supported data types in Aurora DSQL](https://docs.aws.amazon.com/aurora-dsql/latest/userguide/working-with-postgresql-compatibility-supported-data-types.html)
- [Prisma 7: database drivers](https://www.prisma.io/docs/orm/v7/core-concepts/supported-databases/database-drivers)
- [Turso: a rewrite of SQLite in Rust](https://github.com/tursodatabase/turso)
- [Neon: regions](https://neon.com/docs/introduction/regions)
- [Neon: scale to zero](https://neon.com/docs/introduction/scale-to-zero)
- [Neon: spending notifications](https://neon.com/docs/introduction/spending-notifications)
- [Neon: plans](https://neon.com/docs/introduction/plans)
- [AWS: Aurora DSQL pricing](https://aws.amazon.com/rds/aurora/dsql/pricing/)
- [AWS: Aurora Serverless v2 automatic pause and resume](https://docs.aws.amazon.com/AmazonRDS/latest/AuroraUserGuide/aurora-serverless-v2-auto-pause.html)
