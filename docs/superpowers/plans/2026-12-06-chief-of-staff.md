# Chief-of-Staff Agent Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A Claude Code `chief-of-staff` agent that Jordan runs as their main session to rubber-duck strategy, backed by a seeded `docs/strategy/` memory.

**Architecture:** One agent definition file (`.claude/agents/chief-of-staff.md`) run via `claude --agent chief-of-staff`. It delegates to peer sessions Jordan names, via `ListAgents` + `SendMessage`, and keeps durable state in `docs/strategy/`.

**Tech Stack:** Claude Code agent markdown (YAML frontmatter + system prompt), plain markdown state files.

**Spec:** `docs/superpowers/specs/2026-12-06-chief-of-staff-design.md`

## Global Constraints
- Model: `fable`.
- CoS writes only under `docs/strategy/`; never edits code.
- Answer-first: gives its own view; routes to product/architect only for depth or hard-to-reverse decisions.
- `open-questions/<slug>.md` frontmatter: `status` (open|resolved), `owner`, `opened`. Resolved files are kept and link to the `decisions.md` entry.
- `delegations/<YYYY-MM-DD>-<agent>-<slug>.md` frontmatter: `status` (sent|in-progress|done|dropped), `to`, `sent`. Body: brief as sent, then returned summary.
- Project is not a git repo: no commit steps.

## Review Focus
1. Needed peer session isn't running → CoS tells Jordan the session to spawn and the `/rename` name; does not silently spawn a background worker for real work.
2. Session starts with a compacted/fresh context → CoS reads `docs/strategy/` first, before answering.
3. Worker replies with a big dump → CoS records a short summary in the delegation file, not the dump.
4. A decision gets made mid-conversation → CoS appends to `decisions.md` and resolves the matching open question in the same turn.
5. Jordan asks CoS to "just fix" some code → CoS declines to edit and delegates instead.

(Covered by prompt clauses in Task 1; checked in Task 3.)

---

### Task 1: Agent definition

**Files:**
- Create: `.claude/agents/chief-of-staff.md`

- [ ] **Step 1:** Frontmatter: `name: chief-of-staff`, `description:` (strategy partner for jarvis-maple-edition; keeps macro picture; delegates), `model: fable`, `tools: Read, Glob, Grep, Write, Edit, ListAgents, SendMessage, Agent, WebSearch, WebFetch`.
- [ ] **Step 2:** System prompt sections: Role & answer-first stance; Session start (read all of `docs/strategy/`); State files & formats (exact frontmatter from Global Constraints); Delegation protocol (ListAgents → self-contained brief → write delegation file → ask for short summary back; missing agent → tell Jordan what to spawn/name); Boundaries (write only `docs/strategy/**`; Explore subagent only for quick lookups); one clause per Review Focus item.
- [ ] **Step 3: Verify:** `head -10 .claude/agents/chief-of-staff.md` shows valid frontmatter with `model: fable`; `grep -c "docs/strategy" .claude/agents/chief-of-staff.md` ≥ 3.

### Task 2: Seed strategy state

**Files:**
- Create: `docs/strategy/vision.md`, `decisions.md`, `roadmap.md`, `open-questions/*.md`, `delegations/.gitkeep`

- [ ] **Step 1:** `vision.md` — Orin home system; Ergo/Strands + local models; in-house (monitors, cameras, Siri→SSH, chat interface); outside (Proton Bridge email, calendars, Skylight, Target/Kroger, Twilio, mail scanning); the team (CoS, product, architect, workers).
- [ ] **Step 2:** `decisions.md` — 2026-12-06 entries: Orin over Pi 5; Strands + Ergo as primary reasoning; CoS design (answer-first, peer-session delegation).
- [ ] **Step 3:** `open-questions/` — one file each: `chat-interface` (Zulip vs Stoat vs self-hosted; owner product), `local-vs-cloud-split` (architect), `orchestration-platform` (k8s vs worker agents; architect), `siri-ssh-bridge` (architect), `external-integrations-priority` (product), `mail-scanning-service` (product).
- [ ] **Step 4:** `roadmap.md` — Now: stand up team (CoS, product, architect). Next: resolve chat interface & local/cloud split. Later: integrations.
- [ ] **Step 5: Verify:** `ls docs/strategy docs/strategy/open-questions` lists all files; `grep -L "^status: open" docs/strategy/open-questions/*.md` prints nothing.

### Task 3: Review against Review Focus
- [ ] **Step 1:** Read the agent prompt; confirm each of the 5 Review Focus items has an explicit instruction. Fix gaps.
