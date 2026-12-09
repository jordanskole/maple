# Architecture overview

**Status: proposed.** This is the picture ADRs 0001 to 0007 recommend. None of them is accepted yet. Updated 2026-12-07, after Jordan's answers on the run substrate, cost shape and the Orin's role.

## The shape

A thin control plane on AWS, and a set of boxes that plug into it. A box runs on AWS or on the Orin. Automations are the backbone; agents are actions inside them.

Coordination lives on AWS, where it costs cents and stays up when the house does not. The Orin does the work that must be at home (Proton Bridge) and, after slice one, metered work that can wait in a queue: reading attachments, speech, embeddings, and model jobs a small local model does well enough. No fixed monthly cost is the target.

```
                         Family phones (browser, no VPN)
                                     │ HTTPS, signed in
┌────────────────────────────────────┼─────────────────────────────── AWS, us-east-2 ─┐
│                                    ▼                                                │
│   ┌──────────┐    ┌─────────────────────────────────────────────┐   ┌───────────┐   │
│   │ Chat box │◄──►│              CONTROL PLANE                  │◄─►│ Extractor │   │
│   └──────────┘    │  event intake ─► event log ─► router        │   │ (Strands  │   │
│                   │  automation registry (definitions as data)  │   │  + Ergo,  │   │
│   ┌──────────┐    │  runner (XState in a durable function)      │   │  no tools)│   │
│   │ Calendar │◄──►│  identity (Cognito) and permissions         │   └───────────┘   │
│   │   box    │    │  store: SQL/Prisma + Parquet on S3          │                   │
│   └────┬─────┘    │  vault paths (credentials only)             │                   │
│        │          └───────────────▲─────────────────────────────┘                   │
└────────┼──────────────────────────┼──────────────────────────────────────────────────┘
         │ CalDAV                   │ outbound HTTPS only, rotating credentials
         ▼                          │
   iCloud family calendar   ┌───────┴──────────────────────────── Home ─┐
         │                  │  Orin: Docker Compose under systemd      │
         ▼                  │   ┌──────────────────────────────────┐   │
      Skylight              │   │ Mail collector box, per parent   │   │
                            │   │  Proton Bridge + collector       │   │
                            │   │  pushes matched school mail only │   │
                            │   └──────────────────────────────────┘   │
                            └──────────────────────────────────────────┘
```

## Components

| Component | What it is | ADR |
| --- | --- | --- |
| Box | A manifest plus one ARM64 image. Declares the events it publishes, the actions it offers, what it needs and where it runs. | 0002 |
| Event intake and router | Boxes publish typed events to one queue. The router records each event once and starts or advances runs. | 0001, 0002 |
| Automation | Data: a trigger and ordered steps, versioned and immutable. Validated before it can be enabled. | 0001 |
| Runner | An interpreter that walks a definition through XState, behind a small run interface. The slice-one adapter is one Lambda durable function; nothing else imports its SDK. The platform saves progress, retries steps and resumes runs. Approvals and Orin jobs are suspended waits that cost nothing. | 0001 |
| Identity | Cognito for the five people. A stable member id per person. Permissions as `verb:resource@scope` with scopes `self`, `kids`, `household`. | 0003 |
| Agents | Records with an owner and grants. They run inside boxes through Strands and Ergo. | 0003 |
| Vault | A path of secrets per member and one for the house. Credentials only. | 0004 |
| Core store | Config and in-flight state in a small SQL database through Prisma (Postgres hosted on Neon for phase 1, decided 2026-12-07; the host is a connection string and can be replaced). Everything that happened (events, run history, extracted records, model usage) as append-only Parquet on S3, read with DuckDB. A scope on every record. | 0004 |
| Family chat (proposed) | The Matrix spec, run by us: a continuwuity homeserver on one small EC2 instance, our own web client, and one appservice that carries the agents and turns room events into typed events. Sign-in is delegated to our identity provider. Every room event is archived to our store. The first fixed cost, about $11 a month. | 0008 |
| Model ladder | Four rungs named by role: `local` (Orin), `small`, `mid`, `top` (Ergo). Agents and boxes name a rung, never a model. Slice one uses `top` and `small`. | 0006 |

## Data flow: school mail to calendar

1. The mail collector on the Orin reads the parents' mailboxes through Proton Bridge and pushes mail that matches the sender list.
2. The router records the event and starts a run of the school-mail automation.
3. The runner calls the extractor. A cheap vision-capable model turns any scanned page or image into text; Ergo reads the text with no tools and returns dates in a fixed form.
4. The runner asks the chat box to request approval, then suspends the run. Nothing is charged while it waits.
5. A parent approves in chat. The decision is an event; the run resumes.
6. The runner calls the calendar box, which writes to the family calendar. Skylight follows the calendar.

## Trust boundaries

| Boundary | Rule |
| --- | --- |
| AWS to Neon | The one link outside AWS. Functions connect over TLS with a connection string held in Parameter Store. One shared database login for phase 1, so any box holding it can read every table. The Orin never holds it. A nightly export to S3 keeps a copy inside the AWS project. |
| Internet to the homeserver (proposed, ADR 0008; not built) | It would be the only always-on, internet-facing server in the system. One open port (443), no SSH, registration closed, federation off. Member accounts would come only from our identity provider, and agent accounts only from the appservice. The first pass on the Orin is not this: it is on the home network only and uses passwords. |
| Home to AWS | The Orin makes outbound calls only. Nothing at home listens to the internet. One exception inside the house: the first-pass Matrix homeserver (ADR 0008) listens on the home network only. The Orin's role can publish events, read its own queue, write mail objects and read its own credentials. |
| Mailboxes | Stay behind the collector. It offers no actions, so the cloud side cannot ask it to read or search. Changing the sender list needs a parent's approval. |
| Mail content to models | Read by a model with no tools. Agents that can act see only the validated form. |
| People to data | Every request carries a member id and role. Parents reach the kids' data through the `kids` scope. One parent does not reach the other's mail. |
| Agents to actions | An agent holds a subset of its owner's grants and is only shown actions it may call. |
| Boxes to secrets | A box's role reaches only the vault paths its manifest names. Secrets never enter prompts, logs or chat. |
| Anything leaving the house | Preceded by an approval step in the automation. Enforced when the definition is validated. |

## Open before this picture is real

- The family chat: Matrix as in ADR 0008 is proposed, not decided. The server name and the form of account names are permanent and are Jordan's to choose. Two spikes gate it: the homeserver on a small instance, and delegated sign-in. Product still has to decide how an approval reads to the family and how visible parent membership of rooms is to the kids.
- Three spikes: Lambda durable functions in this project, including the two-adapter test; Proton Bridge on the Orin (two instances); DuckDB reading Parquet from S3 in a function. The first also times a connection to Neon from a function.
- Ergo's terms for under-18 users. Its price is now known: $1.10 and $3.30 per million input and output tokens.
- Ergo reads text only. Scanned or image attachments are read by the `small` rung in slice one.
- Firecracker is not adopted (ADR 0007). Jordan to say what he had in mind for it.
- Jordan's confirmation of the hard-to-reverse choices listed in each ADR.

## Earlier notes

- `reviews/2026-12-07-family-agent-chat-specs.md`: review of the two inbox specs.
