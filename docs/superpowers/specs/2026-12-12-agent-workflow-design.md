# Agent workflow rules, and reviewers for the schema and the seams

Approved by Jordan, 2026-12-12.

## Why

Agents work in this repo in different ways, and their pull requests have grown past what the AI reviewer can read: #18, #20 and #22 (74 to 111 files) were only partly reviewed. Everything else derives from `packages/schema`, so mistakes there and in the types between workspaces cost the most.

## Goals

- Every agent works in a worktree, uses superpowers, and ships small stacked PRs.
- Every PR is read completely by the reviewer, or is split until it is.
- Schema and seam changes each get a reviewer of their own.
- No new `unknown` or `any` enters the source code.
- A PR's timeline keeps every AI review it received.

## pr-ping-pong

Jordan's name for the whole loop: CI serves a review of every push (sections 3 and 4), and pr-shepherd returns every finding (section 6), until Jordan merges. The workflow shows up under that name in a PR's checks. The skills keep their own names.

## Non-goals

- Fixing today's `unknown`s (63 in 29 non-test source files on `main`). They are recorded and burned down later.
- Letting AI reviewers block a merge.
- A PR size limit in CI.

## Anti-goals

- Splitting by line count instead of along seams.
- Splitting a PR because of a gap that has nothing to do with its size.
- Editing or deleting an earlier AI review.
- Weakening the review job's sandbox (read-only token, fenced git, no `gh api`).

## Approaches

How reviewers are enforced: all advisory; **lint blocks and reviewers advise (picked)**; or reviewers block too, where a wrong finding or failed run would hold up a merge.

How workflow rules are enforced: written rules only, which agents drift from; **written rules plus a hook (picked)**; or a CI size limit as well, which rewards splitting by line count.

Decided by Jordan: both picks, rules in `.claude/rules/` rather than `CLAUDE.md`, the `~/.claude` change, and the force-push exception.

## Design

### 1. Rules: `.claude/rules/workflow.md`

- Work in a worktree, never the main checkout.
- Use superpowers for every task: brainstorm, plan, implement, verify.
- Give the full absolute path, including the worktree, whenever presenting a spec or plan.
- Split work into a stack with `gh stack`, along seams: schema first, then what derives from it. Specs and plans go in their own PR at the bottom. Each PR passes CI on its own.
- Submit with `gh stack submit --auto --open`. Without `--open` the PRs are drafts, and drafts are not reviewed.
- If the AI review lists files it did not read, split that PR into a stack.
- Answer every finding of every AI review, nits and open questions included, in one comment per review: a table of each finding and its outcome (fixed and where, or not changed and why). Check a finding before accepting or rejecting it. This is what worked on #26 to #28.
- Force-push only through `gh stack`, only on your own stack, never on `main`.
- Treat `packages/schema` with the utmost care: the smallest change that works, in its own PR, with its consumers checked.
- No `unknown` or `any`. Data we do not control (a fetch response, for example) goes through a Zod schema in the expression that receives it.

`start-here.md` links to this file.

### 2. Hook: `.claude/settings.json`

A `PreToolUse` hook on Edit, Write and NotebookEdit refuses a target inside this repo's main checkout and tells the agent to create a worktree. It allows files in any linked worktree and files outside the repo (memory, scratchpad). It also allows gitignored files, such as `.env` and `CLAUDE.local.md`, which exist only in the main checkout. There are no other exceptions. It does not catch edits made through shell commands; the written rule covers those.

### 2b. Retire the standing agents

Delete the chief-of-staff, product and architect agents (`.claude/agents/`). Jordan decided this on 2026-12-12: they did not work out, and two of them could not work in a worktree. The documents they wrote stay. `docs/strategy/decisions.md` records the decision, and `vision.md` and `roadmap.md` stop describing the team as current.

### 3. Current reviewer: `review.yml`

- The workflow passes the PR's base and head SHAs in the prompt, so the denied `gh api` call is no longer a coverage gap.
- The structured output gains `unreadFiles`. The review shows a "Split this PR" section only when that list is not empty, and then the review's first line, which only the workflow writes, says `split`. A file counts as read when every changed line in it was read. Lockfiles and generated files do not count.
- The job checks out `main`. The Claude action then takes `.claude/` and `CLAUDE.md` from the PR's base branch, so a layer of a stack is reviewed with the instructions of the layer below it. Never from the PR itself, and never for a fork, which is not reviewed.
- The `branches: [main]` triggers stay. GitHub checks every layer of a `gh stack` as if it targeted the stack's trunk, so CI and reviews run on all of them (seen on #26 to #34 and #37 to #41). A PR based on another branch without `gh stack` gets neither.
- Each run posts a new pull request review (event `COMMENT`, so it neither approves nor blocks) on the commit it read. Earlier reviews are never edited or deleted. Today each push posts an issue comment and deletes the previous one.

### 4. New reviewers

Both use the current review's locked-down setup, moved somewhere shared rather than copied. Each posts its own reviews the same way, under its own name, and is advisory. Their instructions live in the repo.

| | Schema reviewer | Seam reviewer |
| --- | --- | --- |
| Model | Fable | the current review's default |
| Runs when | the PR's own diff touches `packages/schema` | the PR's own diff touches TypeScript source |
| Looks for | needless or hard-to-reverse contract changes, breaks for consumers and stored data, the package's own rules | `unknown`, `any` and casts, types declared by hand instead of inferred from Zod, untrusted data not parsed at once, duplicate shapes, leaky interfaces |

"Own diff" means against the PR's base, so a stacked PR does not rerun a reviewer for changes lower in the stack.

### 5. Lint

ESLint rejects the `unknown` type, `z.unknown()` and `z.any()` in non-test source; explicit `any` is already rejected. Error callbacks such as `.catch((error: unknown) => …)` are allowed, because JavaScript can throw anything. ESLint's suppressions file records existing uses, so new ones fail the required `checks` job. Lint also catches the `unknown` in `as unknown as X`. Other casts, outside data used without parsing, and swapping one recorded use for another in the same file (ESLint records a count per file) are left to the seam reviewer.

### 6. pr-shepherd (`~/.claude`, outside this repo)

- Its hook also fires on `gh stack submit`, for each PR in the stack.
- It splits a PR when the first line of the latest AI review says `split`, and only if that review is of the PR's current head; older ones are history. Today it skips all bot comments.
- It answers every finding of each AI review as the rules describe, whichever reviewer wrote it.
- For a stacked PR it updates through `gh stack` instead of merging `main`, under the exception above. One session looks after the whole stack, so two never rebase it at once.

## Order

A stack of its own: this spec and the plan, then rules and hook, the current reviewer, the new reviewers, and lint. The `~/.claude` change is made directly, after the rules merge.

Lint merges after the open stack (#25 to #34), which adds seven `unknown`s to the schema package. Merging lint first would fail that stack. The seven are recorded with the rest.

A reviewer's instructions come from the PR's base branch (section 3), so the new reviewers first run on the layer above the one that adds them.

## Checks

- Hook: try each allowed and refused case, including a main-checkout path given from inside a worktree.
- Reviewers: after merging, one PR that touches the schema and one that does not. Push twice to one of them and confirm both reviews remain.
- Lint: a new `unknown` fails, and the recorded ones pass.

## Left to the builder

The shared form of the review setup, the wording of the reviewer instructions, and the format of the suppressions file or files.
