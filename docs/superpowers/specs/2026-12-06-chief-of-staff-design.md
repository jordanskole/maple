# Chief-of-Staff Agent — Design (short)

*2026-12-06*

## Intent
One strategy agent for Jordan to rubber-duck with about jarvis-maple-edition (always-on headless Jetson Orin home system; Strands + AWS Ergo for heavy work, local models on the Orin for some tasks). It holds the macro picture — what we're building, what's decided, what's open, what's next — and keeps implementation detail out of its own context by delegating to agents Jordan spawns in their own terminals.

## Goals / non-goals / anti-goals
- **Goal:** a durable strategic memory that survives sessions and compaction; fast, opinionated rubber-ducking; clean handoffs to named peer sessions (product, architect, workers).
- **Non-goal:** defining the product and architect agents (Jordan creates those separately); doing implementation.
- **Anti-goal:** a CoS whose context fills with diffs, logs, and file dumps; a CoS that silently does work Jordan can't see in a terminal.

## Approaches
1. **Claude Code agent run as the main session (`claude --agent chief-of-staff`), delegating by SendMessage to peer sessions Jordan names. — Picked.** Matches Jordan's prior pattern: they spawn workers themselves and can see/talk to them.
2. Ordinary subagent invoked from a main chat — rejected: subagents can't spawn or message agents, so it can't delegate.
3. Strands harness agent in `src/` — rejected: that's the product being built, not the dev team.

## Decisions
- **Answer-first:** CoS gives its own view immediately; pulls in product/architect only when a question needs real depth or the decision is hard to reverse.
- **State lives in `docs/strategy/`**, owned by CoS, readable by all agents:
  - `vision.md` — what the system is and why (in-house devices, Siri→SSH, chat interface, outside integrations).
  - `decisions.md` — decision log (date, decision, why, who/which agent).
  - `open-questions/<slug>.md` — one file per undecided item; frontmatter `status` (open/resolved), `owner` (agent), `opened`; body: the question, why it matters, options so far. On resolution: `status: resolved` + link to the `decisions.md` entry (files are kept, not deleted).
  - `roadmap.md` — now / next / later.
  - `delegations/<YYYY-MM-DD>-<agent>-<slug>.md` — one file per handoff; frontmatter `status` (sent/in-progress/done/dropped), `to`, `sent`; body: the brief as sent, then the returned summary.
- **Reads `docs/strategy/` at session start**; updates it whenever something is decided or delegated.
- **No code edits.** Writes only `docs/strategy/**` and handoff messages. Read-only on the rest of the repo; may use a quick Explore subagent for lookups it needs a conclusion from.
- **Delegation:** `ListAgents` to see named sessions, `SendMessage` with a self-contained brief (goal, context, constraints, what to report back — a short summary, not dumps). If the needed agent isn't running, it tells Jordan what session to spawn and what to name it.
- **Model: Fable** (`model: fable` in frontmatter).
- Seeds `docs/strategy/` with what's known today (this conversation).

## Left to the builder
Exact prompt wording; tool list in frontmatter.
