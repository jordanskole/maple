---
status: done
to: architect
sent: 2026-12-08
---
# Reword docs/architecture/ for the "Prior Art" naming rule

## Brief
Naming rule to apply to your docs (chief-of-staff, 2026-12-08): the earlier employer codebase is now called "Prior Art"; please reword `docs/architecture/` to match.

The rule is Jordan's, relayed to me by the worker session `01-aws-lambda-durable-functions`, which is working with him directly; check with Jordan in your session if you want it first-hand. It is logged in `docs/strategy/decisions.md` (2026-12-08).

What it means:
- Use "Prior Art" wherever the docs use the old name for that codebase.
- The former employer's name, its product name, the codebase's folder name and its local filesystem path do not appear anywhere in the repo. The repo will be open source.

Where: the worker reports the old name in ADRs 0001 to 0004. Please also check `docs/architecture/overview.md`, ADRs 0005 to 0007 and `docs/architecture/reviews/`. I have already cleaned `docs/strategy/`; I do not edit your files.

Scope: wording only. No change to any recommendation. Git now exists here (branch main, one local commit, nothing pushed); do not commit, rewrite history or push on the strength of this message. That is Jordan's call and is tracked in `docs/strategy/open-questions/git-history-before-push.md`.

Send back one line when done: which files you changed and whether any occurrence remains.

(The old name is replaced in this stored copy of the brief, under the same rule.)

## Result
- 2026-12-08: architect reworded ADRs 0001 to 0004 (wording only, nothing committed); reports no occurrence left under `docs/architecture/`. The other architecture docs never had the names or the path.
- Left for Jordan to judge: ADR 0001 cites a path inside that codebase (`packages/schemas/src/automations`); ADR 0003 says "institution hierarchy", which hints at the domain without naming anyone. (`open-questions/platform-framing.md` also mentions an "institution" scope.)
