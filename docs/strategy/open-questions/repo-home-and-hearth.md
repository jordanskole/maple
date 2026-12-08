---
status: resolved
owner: jordan
opened: 2026-12-07
---
# Which repo does Family Agent Chat live in, and how does `jordanskole/hearth` relate to jarvis-maple-edition?

**Resolved:** see decisions.md — 2026-12-07 hearth is ported into this repo; it was the spike

**Why it matters:** The logged decision is a single open-source repo another household can clone and deploy. The two inbox specs (2026-12-06, from Claude Cowork) point elsewhere: the chat spec says "new repo", and the connectors spec extends `jordanskole/hearth` (its existing Strands loop, hosted Postgres, file bucket, and Duet interface). Until this is settled, the specs can't be placed on the roadmap, and the two specs can't be reconciled with each other on where things run or where data lives.

**Facts from architect's review (2026-12-07):** hearth is a separate repo marked private, with household specifics in its design; its store is Neon Postgres (not AWS); its extractor calls Claude through Jordan's local Claude Code login rather than Strands + Ergo. This repo today has only a hand-run script that calls Bedrock, so the "Strands loop already running on AWS" the connectors spec assumes does not exist yet. Architect rates this the first hard-to-reverse choice to confirm.

**Options so far:**
- Build it here; treat hearth as prior art to port from.
- hearth is the core and this repo becomes the Orin/home side of it.
- Merge the two repos into one.
- Keep them separate (would need the single-repo decision revisited).
