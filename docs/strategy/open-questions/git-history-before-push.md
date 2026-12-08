---
status: resolved
owner: jordan
opened: 2026-12-08
---
# Is git history rewritten before the first push?

**Why it matters:** The repo was initialised on 2026-12-08 with a first commit of all docs as they stood. That commit contains the earlier employer's name, the old name for its codebase, and local paths, all of which the naming rule (decisions.md, 2026-12-08) keeps out of the repo. The repo is meant to be open source, and once it is pushed the old text is public and hard to withdraw. Nothing has been pushed yet.

**Options so far:**
- Re-make the initial commit once the strategy and architecture docs are cleaned (worker's suggestion; cheap while there are only a few local commits).
- Keep history as is and accept the old wording in it.

**Update 2026-12-08:** the scaffold is on branch `scaffold` (15 commits on top of the first one). Jordan plans two public remotes, `jordanskole/maple` (long-term) and `jordanskole/init` (a starter); both are empty. Public remotes make this a decision to take before the first push, not after. Architect's ADRs are now reworded too.

**Resolved:** see decisions.md — 2026-12-08 Rewrite git history, then push; maple is public with everything, init is a generic starter.

**To check before any push (as written before the push):** that no occurrence remains in the working tree (strategy docs cleaned 2026-12-08; architect's ADRs and the worker's spec still to confirm), and that no secrets or `.env` files are in any commit.
