# ADR 0005: First-slice boxes, the Orin's role, Proton Bridge, and cost

- **Status:** proposed (2026-12-07; revised twice the same day after Jordan's answers)
- **Answers:** `open-questions/proton-bridge-host.md`; the slice-one part of `local-vs-cloud-split.md`
- **Related:** ADR 0001 to 0004

**What changed in this revision:** the Orin's role is now stated as "metered compute at home, coordination on AWS"; the cost table is restated against a $0 fixed target with Ergo's real price; Ergo's text-only limit is handled; the Bridge layout is one per parent; the Bridge fallback and the calendar account are left open at Jordan's request.

**Second revision:** scanned and image attachments are now read in slice one by a cheap vision-capable model on Bedrock (ADR 0006); the core store is a small database plus Parquet on S3 (ADR 0004), with no fixed cost; the spike list changes. **Third revision:** Jordan decided the phase-1 database: Prisma on Postgres hosted on Neon (ADR 0004). It is outside AWS, has no monthly minimum, and adds no spike.

## Context

First slice (logged 2026-12-07): school mail and calendar, with a multi-person family-style chat. Proton stays, so Proton Bridge must run somewhere. No VPN on family phones.

Logged since the first draft:

- The Orin is the Jetson Orin Nano Super, 8 GB. It exists for speech, embeddings and keeping cost down. It is the less available side: home internet or power can go out. Other devices at home are available too.
- Aim for $0 fixed cost, everything else pay-per-use, about $50 a month in total. A daily token budget guards the spend limit. Nothing so far needs real time.
- Durable functions are the intended run substrate (ADR 0001).

## The split between AWS and the Orin

Jordan said two things that pull in different directions: run as much as possible on the Orin to save money, and expect the Orin to be the less available side. Chief-of-staff read this as a split, not a flip. **I agree with that reading.**

| Goes on | What | Why |
| --- | --- | --- |
| **AWS** | Coordination: events, the runner, run state, identity, the store, the chat | It must be up when the house is not. At this scale it costs cents, and a suspended run costs nothing. |
| **The Orin** | Metered compute that can wait in a queue: speech, embeddings, reading scanned attachments, and model work a small local model does well enough | This is where the money is. It is also what the Orin was bought for. |
| **The Orin, because it must** | Proton Bridge and the mail collector | Mailbox access stays in the house. |

One correction to the expectation behind "run as much as possible on the Jetson": moving the runner or the store home would save almost nothing, because those cost almost nothing on AWS. What costs money is model calls. The table at the end shows where.

### What happens to a run when the Orin is offline

- A step that needs the Orin is a suspended wait in the runner. The job sits in the Orin's queue. The run costs nothing while it waits.
- Each action has a timeout and one of two policies in its definition: **wait** (stay suspended, up to the queue's retention, and tell the parents once) or **fall back** (run the AWS version of the same action, where one exists).
- The Orin sends a heartbeat. When it has been silent for a set time, the parents' room says "home is offline" once, and again when it returns.
- When the Orin comes back it drains its queue. Mail collection needs no queue: it picks up from where the mailbox left off, and duplicate events are dropped by id.

Durable waits make this cheap and simple. It is the same mechanism as waiting for a parent's approval.

## The automation

```
school mail arrives ──> extract dates ──> ask a parent in chat ──> write to family calendar
   (Orin)              (AWS, small + Ergo)   (AWS, waits)             (AWS)
                                                                        └─> Skylight follows the calendar
```

## Boxes and placement

| Box | Runs | Kind | Publishes | Offers |
| --- | --- | --- | --- | --- |
| **Control plane**: event intake and router, automation registry, the durable runner, core store, identity, vault paths | AWS | Functions | Run and step events | Enable, pause and inspect automations |
| **Mail collector**: one Proton Bridge plus one collector per parent | **Orin** | Daemon, one instance per parent | `Mail.Message.Received`, for mail matching the sender list only | Nothing |
| **Extractor**: hearth's extractor, moved to Strands. The `small` rung reads images and scanned pages; Ergo (`top`) extracts dates from text | AWS in slice one; a local version on the Orin is the first follow-up | Function | `Mail.Dates.Extracted` | `extract_dates` |
| **Chat**: web app, message API, house agent turn | AWS | Functions | `Chat.Message.Posted`, `Approval.Decision.Made` | `post_card`, `request_approval` |
| **Calendar**: CalDAV writer | AWS | Function | `Calendar.Event.Written` | `write_event` |

Notes:

- **The chat box is a placeholder for product's answer.** If product picks a hosted platform, this box becomes an adapter with the same events and actions.
- **The extractor has no tools.** It reads mail text and fills a fixed form. Mail content never reaches an agent that can act.
- **Skylight needs no box.** It follows the iCloud family calendar.
- **Which account writes to the calendar is open**, at Jordan's request. The calendar box takes whatever credential the vault holds.

## Which slice-one steps could run on the Orin

| Step | On the Orin? | Recommendation |
| --- | --- | --- |
| Mail collection | Yes, already | Required. |
| PDF text | Yes | Pulling the text layer out of a PDF attachment is ordinary code, no model. Do it in the collector, as hearth does. |
| Scanned or image attachments | Could, later | Ergo cannot read them. **In slice one the `small` rung on Bedrock reads them** (ADR 0006), for a few hundredths of a cent a page. If reading fails, the parents get a card saying so, with the mail linked. Moving this to the Orin later is a placement change. |
| Date extraction | Possibly | A small local model may be good enough, since the input is short and the output is a fixed form. Savings are small: about a cent per email on Ergo. **Slice one uses Ergo.** Then run a local extractor in shadow (both run, results compared, Ergo's is used) and switch when they agree often enough, keeping Ergo as the fall-back when the Orin is offline. |
| Chat replies | No | Interactive, and the quality matters most here. Ergo. |
| Approval, calendar write | No | No model involved. |

**So no local model in slice one.** Slice one uses two Bedrock rungs, `top` and `small`. That keeps the first slice from depending on a model-quality question, which is the jarvis-net lesson. The box contract makes the later move a placement change, and the shadow run gives a measured answer instead of a guess.

Where the Orin saves real money is later work: speech in and out, and embeddings. Cloud speech is charged by the minute or the character and Ergo cannot do it at all.

### Ergo is text only: what that changes

Ergo takes text in and gives text out. No images, documents or audio. For slice one:

- **Mail bodies:** fine.
- **PDFs with a text layer:** fine, after the collector pulls the text out.
- **Scanned PDFs and image flyers:** read by the `small` rung, which returns text for Ergo to extract from. A failed reading must be a visible card, never a silent skip.
- **Speech:** out of Ergo's reach entirely. That work belongs to the Orin or another service.

Other facts from the model card that shape the design:

- Reasoning cannot be turned off and counts as output, so short tasks still spend some output tokens. Give every call room for it.
- Token counting before a call is not supported. The daily budget is kept from the usage figures each response returns.
- Standard, flexible and batch pricing are the same, so batching mail saves nothing.
- The US profile used from `us-east-2` routes to `us-east-2` only, which fits this project's single-Region rule. Do not switch to the global profile.
- Application inference profiles can tag spend per box or per agent.

## What fits in 8 GB

The Orin Nano Super shares its 8 GB between CPU and GPU. These are estimates from memory, not measurements.

| Always running | Rough memory |
| --- | --- |
| Headless OS, Docker, management agent | about 1 GB |
| Two Proton Bridges | about 0.3 to 0.8 GB together, more with large mailboxes |
| Two collectors | about 0.3 GB |
| **Baseline** | **about 2 GB** |

That leaves about 6 GB. Rough sizes for what could use it:

| Workload | Rough memory |
| --- | --- |
| Speech to text, small to medium model | 1 to 2 GB |
| Text to speech | under 1 GB |
| Embeddings | under 1.5 GB |
| A small language model (3 to 4 billion parameters, quantised) | 2.5 to 3.5 GB |

They will not all sit in memory at once beside a language model. Because jobs are queued and nothing is real time, the Orin can load one model at a time. Measure before relying on any of this.

**Other devices at home.** Not designed for here. Two things they could do, both of which the queue design already allows: act as another worker pulling jobs from a queue, and host Bridge if one of them is an Intel or AMD machine, where the official Bridge build runs.

## How this closes the home-to-cloud risk

- The Orin makes outbound calls only. Nothing at home listens to the internet. (The first-pass Matrix homeserver in ADR 0008 listens on the home network only.)
- **The mail collector offers no actions.** The cloud side cannot ask it to read or search a mailbox. It pushes matched school mail and nothing else.
- The sender list is the sharing rule, as in hearth. **Changing it is an action that needs a parent's approval**, and the collector announces each change in the parents' room.
- The Orin's role can send events, read its own queue, write mail objects to one prefix and read the Bridge credentials. Nothing else.

What a compromise of the AWS side yields: the school mail already collected, and the ability to request a sender-list change that a parent would see. Not the mailboxes.

## Proton Bridge

### Host

**The Orin, built from source, gated by a spike.** I found no official ARM64 Linux build; community ARM64 packages and source builds exist. Each account signs in once by hand.

**The spike (half a day):** build Bridge without its GUI on the Orin's OS, sign in one account, read one message over local IMAP, reboot, confirm it comes back without a person.

**If the spike fails:** left open at Jordan's request. He sees more options than the two I listed and will explore them then. Nothing here is designed around a fallback.

### One shared Bridge or one per parent

| Option | For | Against |
| --- | --- | --- |
| One Bridge holding both accounts | Less memory: one process. One thing to upgrade. | One process and one keychain hold both parents' sessions. One collector can reach both mailboxes. A sign-out, crash or bad upgrade takes both down. |
| **One Bridge container per parent** | Each parent's session, keychain and local mail cache are in their own container and volume. Each collector can only reach its own parent's Bridge. One parent's failure leaves the other working. It matches the per-member vault and the rule that one parent cannot read the other's mail. A parent can be removed cleanly. | A few hundred megabytes more memory. Two containers to upgrade. |

**Recommendation: one per parent.** Chief-of-staff leaned the same way and I agree. The memory cost is affordable in 8 GB, and the isolation is the same line the rest of the design draws between the two parents.

This adds one thing to the box contract: a box can be declared as one instance per member (ADR 0002).

Not verified: two Bridge instances running side by side in containers on the Orin. The Bridge spike should start a second one.

## Monthly cost against a $0 fixed target

### Fixed items

| Item from the first draft | Was | Can it be $0? |
| --- | --- | --- |
| Logs and metrics | $1 to $2 | **Yes.** Short retention and a handful of alarms stay inside the always-free allowance. |
| Domain name and DNS | about $2 | **Yes, two ways.** Use the default AWS web addresses and no custom domain; or point a domain Jordan already owns at it from its existing DNS. A new domain with AWS DNS is the only way this costs money, about $1.70 a month. |
| Encryption keys | $0 to $1 | **Yes.** Use AWS-managed keys. |
| Container image storage for the Orin's boxes | not listed | **Nearly.** A few cents to about 20 cents a month in the AWS registry. True zero means building images on the Orin from the repo. I would pay the cents. |
| Store (Postgres on Neon plus Parquet on S3), identity, vault, Orin management | $0 on Neon's free plan; about $1 to $3 a month on its paid plan (estimate) | Neon is billed by Neon, outside the AWS budget guard. Decided 2026-12-07: the paid plan, which has no minimum, once real mail goes in. Neon has no hard spend cap, only alerts, so the compute size is held at the smallest setting, which caps the worst case at about $19 a month (ADR 0004). Storage on S3 is cents. |

**Fixed total: $0, or under $2 with a new domain.**

What cannot be $0 fixed: nothing in the recommended shape. (ADR 0008, still proposed, would add the first fixed cost, about $11 a month for a chat server. The figures here change only if it is accepted.) The earlier risk of a $15 a month database fallback is gone: the phase-1 database is on Neon, which has no monthly minimum on either plan (ADR 0004). Its worst case on the paid plan, awake all month at the smallest size, is about $19.

### Pay-per-use items

Ergo, US profile: $1.10 per million input tokens, $3.30 per million output tokens, $0.033 per million for cached input.

| Item | Per unit | Assumed volume | Per month |
| --- | --- | --- | --- |
| Extractor | **about 1 cent per school email** (range half a cent to 1.5 cents) | 10 to 30 emails a day | $3 to $9 |
| Reading scanned or image attachments (`small` rung) | a few hundredths of a cent per page | a few pages a day | under $0.10 |
| Chat replies from the house agent | a little under 1 cent per turn | 50 turns a day | about $12 |
| Runner (durable operations) | a fraction of a cent per run | 300 to 900 runs | under $0.25 |
| Functions, queues, API, web hosting, file storage, database | — | family scale | $0 to $1 |
| **Total** | | | **about $15 to $22** |

How the per-email figure is built: about 3,000 input tokens (instructions plus the mail and any PDF text) is about a third of a cent. About 1,500 output tokens, most of it the reasoning that cannot be turned off, is about half a cent. Caching the instructions trims the input part. The volumes are my assumptions; hearth's own counts of school mail would replace them.

This fits $50 with room to spare. It also shows the size of the prize for a local extractor: a few dollars a month. The larger lever is chat: delegating routine turns to the `small` or `mid` rung could cut the $12 line substantially, once there is real usage to tune against (ADR 0006).

**Spend so far:** about $0.15, all of it Amazon Bedrock, all in December 2026. Nothing was charged in November. Read from Cost Explorer on 2026-12-07; its figures can lag by up to a day.

### Guarding the limit

Verified in the project's controls: as a spend limit nears, AWS denies function invocations and model calls. Chat and every automation would stop. So:

- **A daily token budget in the runner**, counted from the usage each model response reports. When it is reached, agent actions pause and the parents' room says so. Everything else keeps running. About $1.50 a day would cap model spend near $45 a month.
- AWS budget alerts at 60% and 80% of $50.
- The extractor skips mail it has already processed, as hearth does.

## What I would defer

Local models, the `mid` rung, speech, embeddings, kid agents, personal agents, the house agent's own mailbox and phone number, texting, stores, voice, the Siri bridge, cameras, and any use of the other home devices.

## Consequences

- Slice one needs one by-hand setup at home (two Bridge sign-ins) and one calendar credential.
- Four of five boxes are on AWS in slice one. The Orin hosts Bridge now and takes on metered work next, starting with attachments and the shadow extractor.
- If the house is offline, mail collection waits and catches up. Chat, approvals and calendar keep working.
- School mail whose dates are only in an image is handled in slice one by a second, cheaper model. That is one more model's behaviour to test.

## Reversibility

- **Extractor placement: easy.** That is the point of the shadow run.
- **Bridge layout (shared or per parent): easy.** Sign in again.
- **Collector with no actions: easy to loosen, so treat loosening as a decision.** Adding a "read mailbox" action is the step that reopens the home-to-cloud risk.
- **Chat built by us versus a platform: hard to reverse** once the family has history in it. Product's question.

## Verified and not verified

- **Verified from the project's billing data:** spend so far.
- **Verified against current docs:** Ergo's prices, text-only input and output, reasoning that cannot be disabled, no token counting, same price across tiers, US profile routing from `us-east-2`; durable-operation pricing; the spend-limit controls denying function invocation and model use; the Cognito free allowance; no official ARM64 Bridge build found.
- **From memory:** always-free allowances for logs, functions and queues; registry storage price; every memory figure for the Orin.
- **Assumptions:** email and chat volumes; token counts per email and per chat turn.
- **Verified in this project:** the `small` rung's default model (Nova Lite) is enabled, runs in `us-east-2`, accepts images, and costs $0.06 and $0.24 per million tokens.
- **Not verified:** how well any model reads real school flyers; Ergo's terms for under-18 users (the model card points only to the AWS Agreement and Service Terms); Bridge building and running headless on the Orin, singly or as two instances; CalDAV writes to iCloud from a function.

## Sources

- [AWS: Amazon Ergo-1.0 model card](https://docs.aws.amazon.com/bedrock/latest/userguide/model-card-amazon-ergo-1-0.html)
- [AWS Lambda pricing](https://aws.amazon.com/lambda/pricing/)
- [AWS: service control policies for projects](https://docs.aws.amazon.com/accounts/latest/reference/scps-and-rcps-for-projects.html)
- [Arch Linux ARM: protonmail-bridge](https://archlinuxarm.org/packages/aarch64/protonmail-bridge)
- [Proton Bridge repository](https://github.com/ProtonMail/proton-bridge)
- [Amazon Cognito pricing](https://aws.amazon.com/cognito/pricing)
