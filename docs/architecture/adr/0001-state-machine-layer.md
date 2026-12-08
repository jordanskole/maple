# ADR 0001: State-machine layer for automations

- **Status:** proposed (2026-12-07; revised twice the same day after Jordan's answers). Stays proposed until Jordan accepts it.
- **Answers:** `docs/strategy/open-questions/state-machine-layer.md`
- **Related:** ADR 0002 (box contract), ADR 0004 (core store), ADR 0005 (the Orin's role)

**What changed in this revision:** the run substrate. The first draft recommended a small runner we write, with Lambda durable functions as the closest alternative. Jordan prefers durable functions from day one (logged 2026-12-07, pending a spike), because the wait, resume and rehydrate pattern was the best part of Azure Durable Functions on Prior Art and rebuilding it by hand there was painful. This revision makes durable functions the intended substrate. The definition format and XState are unchanged.

**Second revision:** Jordan wants the substrate kept portable (logged 2026-12-07). Durable functions stay the slice-one choice, but behind an adapter. See "The portability seam" below, and two additions to the spike.

## Context

Logged decision (2026-12-07): automations are the backbone, agents are actions inside them, and agents can build state machines. The model is Prior Art's: a registry of typed events, automations as data (a trigger plus ordered actions), each run a state machine.

What Prior Art actually ran, from its source (`packages/schemas/src/automations`): a Zod-validated JSON config is turned into an XState v5 machine by a factory. The machine is a pure function. Azure Durable Functions supplied the durability around it, with an orchestrator that restarted itself after every step and carried the snapshot forward by hand. Prior Art never built approval steps, retries, run history or failure reporting.

The first automation here: school mail arrives, an agent extracts dates, a parent approves in the chat, the event lands on the calendar. So the layer must suspend a run for hours or days on a human, survive restarts, and show what happened.

## Two separate choices

1. **The definition format.** What an automation is as data. Agents and people will write these and they accumulate. This is the hard-to-reverse part.
2. **The run substrate.** What stores a run and wakes it up.

## Options considered

| Option | Verdict | Deciding tradeoffs |
| --- | --- | --- |
| **n8n** | No | Licence is the Sustainable Use License, not open source: use is limited to internal business, non-commercial or personal purposes, and redistribution must be free and non-commercial. It is also a second platform with its own credentials store, agent nodes and run store, beside the box contract and Strands. Needs an always-on process, which is a fixed cost. |
| **Activepieces** | No | Core is MIT, with enterprise directories under a separate commercial licence. Same second-platform problem, and heavier to run (application plus Postgres plus Redis, from memory). |
| **Node-RED** | No as the backbone; possible later as a home-devices box | Apache 2.0 and light enough for the Orin. But no saved state per run, no run history, and waits live in memory. |
| **XState v5** | **Yes, as the definition and transition engine** | MIT. A machine is JSON, so it can be schema-checked and statically checked before it runs. It is a library: no process, no cost, runs anywhere. Jordan and Prior Art have used exactly this. It is not durable by itself. |
| **LangGraph** | No | MIT, with a good interrupt-and-resume pattern. But graphs are code, so agent-authored ones cannot be validated the same way; no timers; a second agent framework beside Strands. |
| **Strands (Graph, Swarm, interrupts)** | Use inside an action, not as the backbone | Graphs are code and run within one invocation. Interrupts exist in TypeScript. The docs I read do not describe surviving a restart or waiting for days. |
| **OpenClaw** | No | MIT. A personal-assistant product with its own agent loop; adopting it would replace Strands. Its workflows are prompts and schedules, not definitions that can be validated. |
| **AWS Step Functions (Standard)** | No as the format; **the fallback substrate** | Durable waits, callbacks, retries and execution history from the platform. As a format it fails: each automation would be an AWS resource, so an agent authoring one changes infrastructure. |
| **AWS Lambda durable functions** | **Yes, as the run substrate** | The direct equivalent of Prior Art's Azure runtime: checkpoint and replay, waits with no compute charge, callbacks for human steps, built-in step retries, execution history, runs up to one year. Pay-per-use with no fixed cost. Workflows are code, so our definition format sits on top. Does not run on the Orin. |
| **A runner we write** (function, queue, scheduler, snapshot table) | Last resort | Portable to the Orin, but it rebuilds exactly the part Jordan does not want rebuilt. It also needs to create schedules at run time, which this project's spend-limit controls deny as the limit nears. |

## Recommendation

**Our own typed JSON definition, compiled to an XState machine, interpreted by one durable function.**

### Definition format (unchanged)

- Prior Art's `trigger + ordered actions`, plus three additions Prior Art lacked: an **await** step (wait for a named event such as an approval decision, with a timeout), a **condition** on event data, and a **retry policy** per action.
- Definitions are versioned and immutable. A run is pinned to its version.
- Event names follow Prior Art's `Product.Subject.Verb` with deterministic ids for deduplication.

### How an agent authors one safely (unchanged)

An agent gets one tool: propose a definition. It never writes code and never touches infrastructure. Before anything runs:

1. **Schema check** against the shared schemas package.
2. **Registry check.** Every trigger is a registered event, every action a registered action, and each action's inputs are satisfied by the trigger or an earlier step.
3. **Permission check.** The person the agent acts for holds the permission each action requires (ADR 0003).
4. **Static rules.** A reachable end state, a bounded number of steps, no loop without a wait, and every action marked "leaves the house" preceded by an approval step.
5. **Dry run** against a sample event with fake actions.
6. **A parent enables it in chat.** A new version starts disabled.

Because every automation is data run by the same interpreter, enabling one creates no AWS resource.

### What the runner shrinks to

One durable function. Each run is one durable execution, named from the triggering event's id and the automation version, so a redelivered event cannot start a second run.

The function does four things:

1. Loads the pinned definition, as a checkpointed step.
2. Builds the XState machine from it. This is pure, so it is safe to repeat on every replay.
3. Walks the machine. For each state it performs one durable operation (table below) and feeds the result back to the machine as an event.
4. Emits a run event after each step, so the chat and the audit trail do not depend on the platform's history retention.

| Step in our format | Durable operation | Notes |
| --- | --- | --- |
| Action on an AWS box | A step, with the action's retry policy | The platform checkpoints the result and retries on failure. |
| Action on an Orin box | Wait for callback, with a timeout | The job goes on the Orin's queue with the callback id. The run costs nothing while it waits. See ADR 0005 for what happens if the Orin stays offline. |
| Await approval | Wait for callback, with a timeout | The chat box posts the approval card and stores the callback id on the approval record. A parent's decision completes the callback. A timeout takes the definition's "expired" path. |
| Wait | A timed wait | No compute charge while waiting. |
| Condition | None | XState evaluates it. Pure. |

What disappears compared with Prior Art and with my first draft: saving and restoring snapshots by hand, the self-restarting orchestrator, the run queue, the scheduler, and the retry counter. Replay rebuilds the machine's state from the checkpoint log. That is the part that was hard to get right on Prior Art.

What XState still does: it is the single definition of "what comes next", shared by the validator, the dry run and the runner.

### Who completes a callback

Boxes do not call the runner directly. A box publishes a completion event (`Approval.Decision.Made`, `Mail.Dates.Extracted`) and the router completes the matching callback. This keeps the box contract to "publish events" and keeps the Orin's role from needing any permission on the runner.

### Rules the runner must follow

- **Determinism.** Everything with a side effect or a changing value (time, ids, reads) happens inside a step. Only pure XState transitions happen outside.
- **Small payloads.** Steps pass record ids and storage keys, not mail bodies.
- **Published versions.** Runs are bound to the function version they started on. A deploy publishes a new version; old versions stay until their runs finish.
- **No parallel branches, fan-out or sub-automations** in the format yet. School mail does not need them.

## The portability seam

Logged 2026-12-07: keep the run substrate portable. Durable functions are the slice-one happy path behind an adapter; a later adapter on a message queue or similar must be possible.

### Where the seam is

Two small interfaces, in our own package. Nothing outside one adapter package imports the durable SDK.

| Interface | Who uses it | What it offers |
| --- | --- | --- |
| **Run context** | The interpreter, inside a run | Do a step with a retry policy and get its saved result. Wait for an outside answer, with a timeout. Sleep. Read the time and make ids safely. |
| **Run control** | The router and the chat, outside a run | Start a run with a key that prevents duplicates. Deliver an answer to a waiting run. Inspect, list and stop runs. |

What each part of the system sees:

| Part | Sees |
| --- | --- |
| Automation definitions | Nothing. They are data. |
| The XState machine | Nothing. It is a pure function from state and event to next state. |
| The interpreter | The run context only. |
| Boxes and actions | Queue messages in, events out. They never see either interface. |
| The router and chat | Run control only. |
| The durable-functions adapter | The only package that imports the durable SDK. |

### The rule that makes it real

**All of a run's state lives in the XState machine's context. The interpreter keeps nothing of its own between steps.**

Durable functions rebuild state by replaying. A queue-based adapter would rebuild it by loading a saved snapshot, as Prior Art did. If the machine's context is the whole state, both work from the same interpreter: one replays into it, the other loads it. If the interpreter held its own variables across waits, only the replaying kind could run it, and the seam would be a fiction.

### What a second adapter would have to implement

For a queue plus a store, on another cloud or on the Orin:

- Save the machine snapshot and each step's result, writing only if unchanged.
- A queue that delivers one run's messages in order and redelivers on failure.
- Timers for sleeps and timeouts.
- A table of waiting answers, so a delivered answer finds its run.
- Retry with backoff, and a place for runs that fail for good.
- Duplicate-proof start.
- A history a person can read.

This is the runner from my first draft. It is the list Jordan does not want to build first, which is why it is the second adapter and not the first.

### The cost already flagged, and how the seam eases it

Suspended runs are bound to the function version they started on, so moving off durable functions means letting them finish first.

One design choice softens this: the run events the interpreter emits after each step carry the machine snapshot. A waiting run could then be restarted on a different adapter from its last emitted snapshot and the old one stopped. Not built now; it costs nothing to leave possible.

## The spike (first build task, about one day)

It must prove, in this project and in `us-east-2`:

1. A durable function deploys through CDK and runs. On paper the project's service controls allow every Lambda action; this confirms it in practice.
2. A run suspends on a callback for several hours and resumes when another function completes it. The timeout path fires when nobody answers.
3. A failing step retries with backoff, then fails the run, and the failure is readable through the API (for the chat to show).
4. Starting the same execution name twice produces one run.
5. A new function version can be deployed while a run is suspended, and the old run resumes on its own version.
6. The XState machine and the runner can be unit-tested locally with the SDK's test tools and a fake clock.
7. The measured number of durable operations for one school-mail run, to confirm the cost estimate in ADR 0005.

And, to prove the seam is real without building the second adapter:

8. **One set of scenario tests passes on two adapters:** the durable-functions adapter and an in-memory adapter. We need the in-memory one anyway, for unit tests and for the dry run in the authoring checks, so it is not extra work. The scenarios: approve, time out, retry then fail, restart mid-run.
9. **A dependency check** that fails the build if anything outside the adapter package imports the durable SDK.
10. **A waiting run can be listed and its last snapshot read** through run control, which is what moving it to another adapter would need.

Also read, not tested: the limits on operations per execution and on payload size.

## If the spike fails

1. **Step Functions Standard with one generic state machine.** A single state machine that loops "ask our code for the next step, then do it, wait, or wait for a callback". Our format and XState stay. Durability, retries and history still come from the platform. One state machine for all automations, so agents still create no infrastructure.
2. **The runner we write**, from the first draft. Only if both platform options fail.

## What would change this pick

- **Automations that must run with the internet down at home.** Durable functions do not run on the Orin. Our format, the XState machine and the interpreter would, on a second adapter, but that is deferred. Jordan's point that the Orin is the less available side supports keeping coordination on AWS (ADR 0005).
- **A visual builder before agent authoring** would favour a container tool, at the price of a second platform and a fixed cost.

## Consequences

- The gnarly part is the platform's problem, not ours.
- No fixed cost. A school-mail run is roughly 10 to 15 durable operations, which at the listed rate is a fraction of a cent.
- Approval is a step in an automation, the option added to `approval-model.md`. How approval reads in chat is still product's question.
- Platform history is kept for at most 90 days after a run ends. The run events we emit are the long-term record.
- As this project nears a spend limit, AWS denies function invocations and model calls. Suspended runs would stall until the limit is lifted. The daily token budget (ADR 0005) is what keeps us away from it.
- One adapter is tied to Lambda. The format, the machine and the interpreter are not.
- The seam costs a little discipline: the interpreter may only use what both kinds of adapter can provide, so some durable-function conveniences go unused.

## Reversibility

- **Definition format and event naming: hard to reverse.** Jordan to confirm.
- **Run substrate: moderate.** Runs can be suspended for days and are bound to function versions, so a switch means draining them first, or restarting them from their last emitted snapshot. The seam keeps the change inside one adapter.
- **The two run interfaces: moderate.** Small, but the interpreter, router and chat are written against them.
- **XState itself: moderate.** The machine is generated from our format.

## Verified and not verified

- **Verified against current docs:** durable functions run up to one year, waits carry no compute charge, callbacks are completed through a Lambda API, history is retained 1 to 90 days after completion, executions are bound to a function version, a TypeScript SDK exists, the feature launched in `us-east-2`; the listed price of $8 per million durable operations (quoted for N. Virginia); this project's service allow-list permits all Lambda actions; the spend-limit controls deny function invocation, model use and schedule creation; the n8n and Activepieces licence texts; Strands Graph, Swarm and interrupts in TypeScript; Prior Art's XState usage, from its source.
- **From memory:** Step Functions limits and its callback pattern; LangGraph details; Node-RED's and Activepieces' footprint; that a durable execution can be started with a caller-chosen name for idempotency (the name appears in the execution's identifier; the spike confirms the behaviour).
- **Not verified:** durable functions actually running in this project; CDK support for the durable settings; limits on operations per execution and payload size; whether a suspended run can resume while the spend-limit controls are active.

## Sources

- [AWS: Lambda durable functions](https://docs.aws.amazon.com/lambda/latest/dg/durable-functions.html), [basic concepts](https://docs.aws.amazon.com/lambda/latest/dg/durable-basic-concepts.html), [security and permissions](https://docs.aws.amazon.com/lambda/latest/dg/durable-security.html), [durable functions or Step Functions](https://docs.aws.amazon.com/lambda/latest/dg/durable-step-functions.html)
- [AWS Lambda pricing](https://aws.amazon.com/lambda/pricing/)
- [AWS: service control policies for projects](https://docs.aws.amazon.com/accounts/latest/reference/scps-and-rcps-for-projects.html)
- [n8n LICENSE.md](https://raw.githubusercontent.com/n8n-io/n8n/master/LICENSE.md)
- [Activepieces LICENSE](https://raw.githubusercontent.com/activepieces/activepieces/main/LICENSE)
- [Strands: multi-agent patterns](https://strandsagents.com/docs/user-guide/sdk/multi-agent/multi-agent-patterns/index.md) and [interrupts](https://strandsagents.com/docs/user-guide/concepts/interrupts/index.md)
- [OpenClaw architecture overview](https://ppaolo.substack.com/p/openclaw-system-architecture-overview)
