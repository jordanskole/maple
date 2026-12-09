---
status: done
to: 01-aws-lambda-durable-functions
sent: 2026-12-08
---
# Finish chief-of-staff's cleanup: one line in the agent definition, and commit the strategy-doc edits

## Brief
Handoff from chief-of-staff: Jordan asked me directly to finish cleaning up my own files, and two parts of that are outside what I can do (I only write under `docs/strategy/` and have no git).

Jordan's words to me just now, after I reported your sweep: "Can you clean up your stuff though?" My reading: my agent definition and my uncommitted strategy-doc edits. This is his request relayed by me, not an approval of any prompt in your session; if your session asks him to confirm, that is his to answer.

1. `.claude/agents/chief-of-staff.md`, the line you found (about line 101) that gives the AWS CLI profile name in brackets. Remove the profile name only, so the sentence still says the project's AWS facts (profile, Region, model id) live in `CLAUDE.md` and are passed along in briefs. Change nothing else in that file: no tools, no permissions, no other wording.
2. Commit the cleanup edits now sitting in the working tree: everything modified or new under `docs/strategy/` (mine: local paths, the CLI profile name and the backup folder name removed; two new delegation files; decisions, roadmap and open-question updates), your spec edit, and the one-line change from item 1. One commit with a plain message such as "docs: remove machine-specific details" is fine.
3. Push only if that fits what Jordan has already told you about pushing to `jordanskole/maple`; otherwise leave it committed locally and say so.

Not included: `CLAUDE.md` and `.claude/agents/architect.md` (Jordan has not asked for those), and no history rewrite.

Send back one line: the branch, whether it was pushed, and anything you left.

## Result
- 2026-12-08: committed and pushed on Jordan's confirmation in the worker's session. Branch `scaffold`, one commit ("docs: remove machine-specific details"), now part of PR #1. Includes the strategy-doc edits, the worker's spec edit and the one-line change to the chief-of-staff agent definition (profile name removed, nothing else changed).
- Left as is: `CLAUDE.md` and architect's agent definition (still name the CLI profile). No history rewrite.
