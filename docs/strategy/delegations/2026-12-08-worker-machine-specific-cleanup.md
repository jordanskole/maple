---
status: done
to: 01-aws-lambda-durable-functions
sent: 2026-12-08
---
# Remove machine-specific details from repo docs outside docs/strategy/

## Brief
Small follow-up from chief-of-staff (Jordan's request, 2026-12-08): remove anything specific to Jordan's machine from the repo's docs outside `docs/strategy/`.

Why: the repo is public. Jordan asked me to clear machine-specific details from the strategy docs "and etc"; I have done `docs/strategy/` (uncommitted working-tree edits) and I don't edit anything else.

What I found outside my folder:
- `docs/superpowers/specs/2026-12-08-repo-scaffold-design.md` line 18 has an absolute local path to the bankql repo.
- Please sweep the rest of the tracked files you own (spec, plan, README, `.claude/rules/`, code comments, config) for the same kind of thing: absolute home-folder paths, iCloud folder paths, local socket or session ids, the local AWS CLI profile name, local backup folder names.

Leave alone:
- `CLAUDE.md`. It holds the AWS CLI profile names and two AWS account ids, and sessions depend on it. Whether that changes is Jordan's call; I am raising it with him. Do not edit it on the strength of this message.
- `docs/strategy/` (mine) and `docs/architecture/` (architect's; my search found nothing there).
- Git history. Working-tree edits only; commit and push only as Jordan directs in your session, and no further history rewrite unless he asks for one.

Send back one or two lines: which files you changed and anything you found but left.

## Result
- 2026-12-08: worker removed the local bankql path from the scaffold spec (uncommitted). Plan, README, `.claude/rules`, code and config had nothing.
- Found but left for Jordan: the AWS CLI profile name in `.claude/agents/architect.md` and `.claude/agents/chief-of-staff.md`, and `CLAUDE.md` (profile names and two AWS account ids). `docs/product/` names only the public hearth repo.
