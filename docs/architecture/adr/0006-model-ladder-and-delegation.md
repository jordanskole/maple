# ADR 0006: Model ladder and delegation

- **Status:** proposed (2026-12-07)
- **Answers:** `open-questions/model-ladder.md`; adds to `local-vs-cloud-split.md`
- **Related:** ADR 0001 (runner), ADR 0002 (manifest), ADR 0003 (agents), ADR 0005 (the Orin, cost)

## Context

Logged decision (2026-12-07): agents match a delegated agent to the task, across a ladder of models, from Qwen grinding on the Jetson overnight up to Ergo. The house agent and the personal agents are probably Ergo and should be able to delegate down.

jarvis-net's rule, from Jordan: the model server is a swappable backend, and tool calling lives in one agent tier, so nothing is lost when the backend is swapped.

Constraints: single Region (`us-east-2`), about $50 a month, a daily budget that must hold across every model, and an Orin with about 6 GB free that loads one model at a time.

## Options considered

### How many rungs

| Option | Verdict | Tradeoff |
| --- | --- | --- |
| Two: Ergo and local | No | Leaves nothing for cheap work that needs an answer now, or for when the Orin is offline. |
| **Four, named by role** | **Recommend** | Covers free-but-slow, cheap-and-fast, capable-and-cheap, and best. Small enough to reason about. |
| A catalogue, any model per task | No | Every model is a quality question and a set of licence terms. Nobody maintains that for a family system. |

### Who picks the rung

| Option | Verdict | Tradeoff |
| --- | --- | --- |
| The delegating model picks a model freely | No | Unpredictable cost, and a model that can be talked into using the expensive rung by text in an email. |
| **The rung is declared on the task type; the agent picks a task type** | **Recommend** | Cost and quality are decided by a person once, in data. Chief-of-staff leaned this way and I agree. |
| A router model classifies each request | No | Another model call and another thing to get wrong. |

## Recommendation

### The ladder

Rungs are named by role. Model names live in one table in household config, so a model can be swapped without touching an agent, a box or an automation.

| Rung | What it is for | Default model | Price per million tokens, input / output |
| --- | --- | --- | --- |
| **`local`** | Work that can wait hours and is worth doing for free: overnight batches, embeddings, speech, the shadow extractor, re-reading old mail | A small Qwen on the Orin, sized to fit about 6 GB | $0 |
| **`small`** | Short, structured jobs that want an answer now: classify, pull fields into a form, read an image or scanned page | Amazon Nova Lite | $0.06 / $0.24 |
| **`mid`** | Multi-step delegated work with tools where Ergo is more than the job needs: research a question, draft a summary, work through a list | Qwen3 Next 80B, or Nemotron 3 Super 120B | $0.14 / $1.20, or $0.15 / $0.65 |
| **`top`** | The house agent and personal agents; anything with judgement; authoring automations | Amazon Ergo 1.0 | $1.10 / $3.30 |

Notes on the defaults:

- **All four Bedrock defaults are enabled in this project and offered in `us-east-2` without cross-Region routing.** I checked each. I did not invoke them.
- **`small` is Nova Lite** because it is an Amazon model under the AWS terms only, it reads images, and it runs in the Region. Gemma 3 4B is cheaper still ($0.04 / $0.08) and also reads images.
- **`mid` is not chosen between the two.** A half-day comparison on real tasks should pick it. Qwen has the appeal of being the same family as the local rung.
- Third-party models carry their own licence terms on Bedrock. I have not read them, including what they say about users under 18.
- The `local` model is not chosen. That needs measuring on the Orin.

**Vision is a capability, not a rung.** A task type can require `vision`. Today `small` has it; `top` does not, because Ergo is text only.

### How delegation works

- **Task types are registered**, like actions. A task type declares: its rung, any capability it needs (such as `vision`), the tools the worker may use, the output form, a token cap, and what to do if the Orin is offline.
- An agent delegates by calling one tool with a task type and an input. **It chooses a task type, never a model.** It is only shown task types it has permission to use (ADR 0003).
- **One step up on failure.** If the worker's output fails validation, the task is retried once on the next rung up, and the escalation is recorded. No further climbing.
- The delegated worker is a Strands agent with the rung's model. Its tool loop is the same code on every rung.

Two ways a delegated task runs, depending on the rung:

| Rung | How it runs | What the delegating agent sees |
| --- | --- | --- |
| `small`, `mid` | Inside the same turn, as a sub-agent | The result, in seconds |
| `local` | As a queued job: a step in an automation that waits for the Orin | "Queued; the answer will arrive later." The run resumes when the Orin replies and the result is posted where it was asked for. |

### The overnight Orin rung

- A model-worker box on the Orin drains a queue of `local` jobs. It loads the model once and works through the batch.
- A configured window (overnight by default) keeps it from competing with speech jobs for memory during the day.
- Each job has a deadline. The task type's offline policy is the one already in ADR 0002 and 0005: **wait**, or **fall back** to `small` when the deadline passes.
- The runner holds the run as a suspended wait at no cost (ADR 0001).

### The swappable model boundary

This is jarvis-net's rule made concrete:

- **Agent definitions and box manifests name a rung, never a model.** An agent has a rung. An action that calls a model declares a rung and any capability.
- **One model table** in household config maps each rung to a provider, a model id, a price and its capabilities.
- **One port** resolves a rung to a Strands model. Bedrock for `small`, `mid` and `top`; an OpenAI-compatible server on the Orin for `local`.
- Tool calling stays in the agent tier (Strands), never inside a model server. Swap the server and nothing is lost.

### The daily budget across rungs

- **The budget is in dollars, not tokens.** Each model response reports its usage; the port multiplies by the rung's price from the model table and adds it to one daily total.
- One household cap first. Per-rung or per-agent caps can come later from the same records.
- `local` usage is recorded at $0, with tokens and seconds, so its savings can be seen.
- Usage records are empirical data and go to Parquet. The running daily total is a counter in the database, because it must be read and updated on every call (ADR 0004).
- When the cap is reached: `top`, `mid` and `small` pause and the parents are told. `local` keeps working.

### Scanned PDFs and image flyers in slice one

**Yes: read them in slice one with the `small` rung on Bedrock. Do not wait for the Orin.**

- An image or scanned page goes to Nova Lite, which returns the text. Ergo then extracts dates from that text exactly as it does for a mail body.
- Cost is a few hundredths of a cent per page.
- If the reading fails or comes back empty, the parents get the "could not read this attachment" card. A parent sees the source and approves before anything reaches the calendar either way.

This reverses one line of ADR 0005, which had scanned attachments unhandled in slice one. **It does not change "no local model in slice one".** The Orin still hosts only Bridge in slice one. The local rung arrives after it, starting with the shadow extractor.

So slice one uses two rungs: `top` and `small`.

## What I would defer

- The `local` rung and its model choice.
- The `mid` rung, until an agent has work for it. Slice one has none.
- Agents proposing new task types. People register them at first.
- Per-agent and per-rung budgets.
- Speech and embedding models. They are jobs for the Orin, on the same queue, but they are not rungs of this ladder.

## Consequences

- Cost becomes a property of the task type, set once by a person.
- Slice one gains a second model with its own behaviour to test. Small, but real.
- A new model is a one-line change to the model table and a comparison run.
- The escalation rule means a bad `small` result costs one extra call, not a wrong calendar entry.

## Reversibility

- **Rung names (`local`, `small`, `mid`, `top`) and "name a rung, never a model": hard-ish to reverse.** They end up in every agent definition, manifest and task type. Jordan to confirm.
- **Which model sits on a rung: easy.** That is the point.
- **Task types as the unit of delegation: moderate.**

## Verified and not verified

- **Verified in this project (read-only queries, 2026-12-07):** Nova Lite, Nova Micro, Gemma 3 4B, Ministral 3 8B, Qwen3 Next 80B, Nemotron 3 Super 120B and GLM 4.7 Flash are listed in `us-east-2` and show as authorized and available; which of them accept images; their standard prices in `us-east-2` from the AWS price list.
- **Verified from docs:** Ergo's price and that it is text only.
- **From memory:** that Strands' TypeScript SDK can talk to an OpenAI-compatible local server; that Nova Lite accepts a PDF directly as a document, without rendering pages to images first; typical token counts for an image.
- **Not verified:** any of these models actually invoked from this project; quality of any rung on real school mail or flyers; third-party licence terms; a Qwen that fits the Orin.

## Sources

- [AWS: Amazon Ergo-1.0 model card](https://docs.aws.amazon.com/bedrock/latest/userguide/model-card-amazon-ergo-1-0.html)
- [Amazon Bedrock pricing](https://aws.amazon.com/bedrock/pricing/)
- [Strands: multi-agent patterns](https://strandsagents.com/docs/user-guide/sdk/multi-agent/multi-agent-patterns/index.md)
