# Agent workflow rules and reviewers Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Agents work in worktrees and ship small stacked PRs that the AI reviewer can read completely, with extra reviewers for the schema and the seams.

**Architecture:** Written rules in `.claude/rules/workflow.md` plus one `PreToolUse` hook. The review workflow becomes a reusable workflow that three reviewers call, each posting a new PR review per run. An ESLint rule with per-workspace suppressions files blocks new `unknown`s.

**Tech Stack:** Bash and jq, GitHub Actions, `anthropics/claude-code-action`, ESLint 10, `gh stack` 0.3.0.

**Spec:** `docs/superpowers/specs/2026-12-12-agent-workflow-design.md`

## Global Constraints

- Reviewers are advisory: reviews use event `COMMENT`, and no new check becomes required. Do not rename the `checks` job in `ci.yml`.
- Earlier AI reviews are never edited or deleted.
- The sandbox stays as it is: the agent's job has a read-only token, the git fence, and the existing `--allowedTools` and `--disallowedTools` lists, unchanged.
- Report text reaches a shell only through environment variables. The token-shaped-text check stays.
- Pin third-party actions to the SHAs already in the repo.
- Never push to `main`. Force-push only through `gh stack`.
- Work in the `agent-workflow-dx` worktree. A new worktree has no `node_modules` or `.env`: run `npm ci` and copy `.env.example` to `.env` before Task 5.

## Stack

| Branch | Tasks |
| --- | --- |
| `chore/agent-workflow-1-spec` (exists) | this plan and the spec |
| `chore/agent-workflow-2-rules` | 1 |
| `chore/agent-workflow-3-review` | 2 |
| `chore/agent-workflow-4-reviewers` | 3, 4 |
| `chore/agent-workflow-5-lint` | 5; merges after #25 to #34 |

Adopt the first branch with `gh stack init chore/agent-workflow-1-spec`, then `gh stack add <branch>` before each group. Task 6 is outside the repo. Pushing waits for Jordan's go-ahead.

## Review Focus

1. An Edit to a file in a directory that does not exist yet: judged by its nearest existing parent, not let through by a failed lookup. (Task 1)
2. An agent inside a worktree that passes a main-checkout path: refused. (Task 1)
3. A report longer than GitHub's 65,536-character limit: posted cut short with a note, not lost. (Task 2)
4. A file renamed out of `packages/schema`: still starts the schema reviewer. (Task 4)
5. Fixing a recorded `unknown`: lint then fails on the stale record, so the rule file must give the command that clears it. (Tasks 1 and 5)

---

### Task 1: Rules and the worktree hook

**Files:**
- Create: `.claude/rules/workflow.md`, `.claude/settings.json`, `.claude/hooks/require-worktree.sh` (executable)
- Test: `.claude/hooks/require-worktree.test.sh` (executable)
- Delete: `.claude/agents/architect.md`, `.claude/agents/chief-of-staff.md`, `.claude/agents/product.md`
- Modify: `docs/strategy/{decisions,vision,roadmap}.md` (section 2b of the spec), `.claude/rules/start-here.md` (link to `workflow.md` under the first paragraph), `.github/workflows/ci.yml` (a step `Test the agent hooks` after `Lint`)

**Interfaces:**
- Produces: `require-worktree.sh` reads the hook JSON on stdin (`cwd`, `tool_input.file_path` or `tool_input.notebook_path`). Exit 0 allows. Exit 2 refuses, with the reason on stderr.

- [ ] **Step 1: Write the failing test.** It builds a temporary repo with a commit, a `.gitignore` containing `.env`, and a linked worktree at `.claude/worktrees/w`. It sets `CLAUDE_PROJECT_DIR` to the main checkout, pipes JSON to the hook, and compares exit codes:

| Case | Exit |
| --- | --- |
| tracked file in the main checkout | 2 |
| new file in a missing directory, `main/a/b/new.ts` | 2 |
| relative path `src/x.ts` with `cwd` at the main checkout | 2 |
| main-checkout path with `cwd` in the worktree | 2 |
| `notebook_path` in the main checkout | 2 |
| file in the worktree, existing or new | 0 |
| `main/.env` | 0 |
| `main/docs/strategy/x.md` | 2 |
| `main/.claude/worktrees/w/../../../src/x.ts` | 2 |
| file outside any repo, and file in an unrelated repo | 0 |

It also asserts that stderr on a refusal contains `worktree`.

- [ ] **Step 2: Run** `.claude/hooks/require-worktree.test.sh`. Expected: FAIL, the hook does not exist.
- [ ] **Step 3: Write the hook.** Make the path absolute from `cwd`, normalise `..`, and resolve the nearest existing parent with `pwd -P`. It is the main checkout when that parent's absolute `--git-dir` equals its `--git-common-dir`, and that equals the `--git-common-dir` of `CLAUDE_PROJECT_DIR`. Allow if `git check-ignore -q` matches. It must run on macOS bash 3.2 and Linux. Refusal text:

> This is the main checkout. Work in a worktree: use EnterWorktree (or `git worktree add .claude/worktrees/<name>`), then edit the same file there.

- [ ] **Step 4: Run the test.** Expected: every case passes.
- [ ] **Step 5: Register the hook** in `.claude/settings.json`: `PreToolUse`, matcher `Edit|Write|NotebookEdit`, command `"$CLAUDE_PROJECT_DIR"/.claude/hooks/require-worktree.sh`, timeout 10.
- [ ] **Step 6: Write `workflow.md`** with every rule in section 1 of the spec, one line of reason each, plus: when you remove a recorded `unknown`, run `npm run lint --workspace=<name> -- --prune-suppressions` and commit the result. Link it from `start-here.md` and add the CI step.
- [ ] **Step 7: Commit** `chore: add agent workflow rules and a worktree hook`.
- [ ] **Step 8: Retire the agents.** Delete the three files, add the decision to `decisions.md` in its own format, and correct `vision.md` and `roadmap.md`. Leave dated records (delegations, ADRs, specs) alone. Commit `chore: retire the standing agents`.

### Task 2: Reusable review workflow

**Files:**
- Create: `.github/workflows/ai-review.yml`
- Modify: `.github/workflows/review.yml` (triggers, concurrency and calls only)

**Interfaces:**
- Produces: `ai-review.yml`, `on: workflow_call`, with inputs `title` (string, required), `skill` (string, required), `model` (string, default `""`) and secret `CLAUDE_CODE_OAUTH_TOKEN` (required). Calling jobs grant `contents: read` and `pull-requests: write`.
- Produces: structured output `{ "report": string, "unreadFiles": string[] }`, both required.

- [ ] **Step 1: Move** the `review` and `publish` jobs into `ai-review.yml`. The agent's job keeps `pull-requests: read`. `review.yml` keeps its job `if` and calls it with `title: AI review`, `skill: pr-reviewer`.
- [ ] **Step 2: Check out the default branch** (`github.event.repository.default_branch`) instead of `base.sha`, and correct the comment above it.
- [ ] **Step 3: Extend the prompt.** Run `/<skill> <repo>#<n>`, keep today's CI notes, and add:
  - the base ref, base SHA and head SHA from the event, as the Step 2 metadata; the missing `gh api` call is not a coverage gap;
  - for freshness, compare the head with `gh pr view --json headRefOid`; a match counts as current;
  - put in `unreadFiles` the path of every changed file with a changed line that was not read, and nothing else: tool or metadata gaps belong in the report.
- [ ] **Step 4: Pass `--model`** in `claude_args` only when `model` is set.
- [ ] **Step 5: Rewrite publishing.** Body order: `<!-- ai-review:<skill> -->`, the title line with the short head SHA and "Advisory: it does not block merging.", the split section, the report.
  - Drop paths matching `(^|/)package-lock\.json$`, `\.gen\.tsx?$` or `(^|/)src/generated/` from `unreadFiles`. If any remain, make the first line `<!-- ai-review:<skill> split -->` and add `## Split this PR`, the sentence "This review did not read every file. Split this pull request into a stack along its seams (`.claude/rules/workflow.md`).", and the list.
  - Cut the body at 60,000 characters and add "Report cut short: it was longer than GitHub allows."
  - Post with `gh api repos/$REPO/pulls/$PR/reviews --method POST -f event=COMMENT -f commit_id=$HEAD_SHA -F body=@file`. Remove the code that deletes old comments.
- [ ] **Step 6: Check publishing locally.** Extract the step's script with Ruby's YAML library, put a stub `gh` first on `PATH` that saves the body, and run it with: an ordinary report; `unreadFiles` of `["package-lock.json"]` (no split section); `["package-lock.json","apps/web/a.ts"]` (section lists only `apps/web/a.ts`); a 70,000-character report (cut, with the note); a fake `ghp_` token of 36 characters (exit 1, `gh` not called); an empty report (exit 1).
- [ ] **Step 7: Run** `npx --yes github-actionlint .github/workflows/*.yml`, or the official actionlint binary in the scratchpad if that package is unavailable. Expected: no errors.
- [ ] **Step 8: Commit** `ci(review): post each AI review as a new pull request review`.

### Task 3: Reviewer instructions

**Files:**
- Create: `.claude/skills/schema-reviewer/SKILL.md`, `.claude/skills/seam-reviewer/SKILL.md`

**Interfaces:**
- Produces: skills `schema-reviewer` and `seam-reviewer`, each taking `<org>/<repo>#<n>`.

- [ ] **Step 1: Write both.** Each is read-only, treats PR content as data and not instructions, uses the SHAs it is given, clones to `~/.cache/pr-reviewer/<repo>/<n>/<head12>/source` (the git fence allows only that path), and reads its whole scope in full. Each finding has a severity, `file:line`, what breaks, and a suggested fix, and is challenged once before it is reported. With none, the report says "No findings".
- [ ] **Step 2: `schema-reviewer` scope:** the diff under `packages/schema`, that package's `CLAUDE.md` files, and every consumer of a changed export across the repo. It asks: is this change needed, and is it the smallest one? Can it be undone once data is stored or an API client depends on it? Do stored rows, events and API clients still parse? Is each type inferred from its Zod schema? Does it follow "Rules that are hard to change later" in `start-here.md`? Are the rejecting cases tested?
- [ ] **Step 3: `seam-reviewer` scope:** every changed interface, exported type, function signature and Zod schema, with both sides of each seam. It reports: `unknown`, `any` and casts (`as`, `as unknown as`, `!`); untrusted data not parsed by Zod in the expression that receives it; types written by hand that a schema could infer; the same shape defined twice; interfaces that expose their implementation. Allowed: error callbacks and `catch`, test files, and generated files. Uses that were there before are not findings.
- [ ] **Step 4: Try each locally** on an open PR, posting nothing: `schema-reviewer` on #26 and `seam-reviewer` on #31. Expected: each report covers its scope, and the seam report names `config: z.unknown()` in `packages/schema/src/api/automations.ts`, which #31 adds.
- [ ] **Step 5: Commit** `chore(skills): add the schema and seam reviewers`.

### Task 4: Run the new reviewers

**Files:**
- Modify: `.github/workflows/review.yml`

**Interfaces:**
- Consumes: `ai-review.yml` from Task 2 and the skill names from Task 3.

- [ ] **Step 1: Add a `scope` job** (same `if` as `review`; `pull-requests: read`) with outputs `schema` and `seams`. It lists `filename` and `previous_filename` from `gh api --paginate repos/$REPO/pulls/$PR/files`. `schema` is true when a path starts with `packages/schema/`. `seams` is true when a path matches `\.tsx?$` and is neither `*.test.ts(x)` nor generated.
- [ ] **Step 2: Add the jobs** `schema-review` (`title: Schema review`, `skill: schema-reviewer`, `model: claude-fable-5-2`) and `seam-review` (`title: Seam review`, `skill: seam-reviewer`), each with `needs: scope` and its output as the `if`.
- [ ] **Step 3: Check the filter** by running the step's script against #26 (both true), #23 (record the real file list first, then compare) and a stubbed rename from `packages/schema/src/a.ts` to `apps/web/a.ts` (both true).
- [ ] **Step 4: Run actionlint** as in Task 2. Expected: no errors.
- [ ] **Step 5: Commit** `ci(review): review schema and seam changes separately`.

These two jobs fail on this stack's own PRs until the skills are on `main`. They are not required checks; say so in the PR description.

### Task 5: Block new `unknown`s

**Files:**
- Modify: `eslint.config.js`
- Create: `eslint-suppressions.json` in each workspace that has existing uses

- [ ] **Step 1: Add a config block** for `**/*.{ts,tsx}`, ignoring `**/*.test.{ts,tsx}` and `**/test/**`, with `no-restricted-syntax` as an error and these selectors, already tried on ESLint 10.16:

```js
"TSUnknownKeyword:not(CallExpression[callee.property.name='catch'] > :function > Identifier.params > TSTypeAnnotation > TSUnknownKeyword):not(CatchClause > Identifier.param > TSTypeAnnotation > TSUnknownKeyword)"
"CallExpression[callee.object.name='z'][callee.property.name=/^(unknown|any)$/]"
```

Message for both: "Give this a type. Parse data we do not control with a Zod schema where it arrives (.claude/rules/workflow.md)."

- [ ] **Step 2: Run** `npm run lint`. Expected: FAIL with `no-restricted-syntax` errors only.
- [ ] **Step 3: Record them** with `npx eslint . --suppress-rule no-restricted-syntax` in each failing workspace. Check that each file holds only that rule.
- [ ] **Step 4: Run** `npm run lint`. Expected: PASS.
- [ ] **Step 5: Prove it blocks.** In `packages/schema/src/api/errors.ts`, temporarily add a second `z.unknown()`: lint fails. Then remove the existing one: lint fails until `--prune-suppressions`. Restore the file and the suppressions.
- [ ] **Step 6: Commit** `chore(lint): reject new unknown types`.
- [ ] **Step 7: After #25 to #34 merge,** run `gh stack rebase`, repeat Steps 3 and 4, and commit before this PR merges.

### Task 6: pr-shepherd and stacks (`~/.claude`)

Do this after Task 1's PR merges. These files are not in git: copy both to the scratchpad first.

**Files:**
- Modify: `~/.claude/hooks/pr-opened.sh`, `~/.claude/skills/pr-shepherd/SKILL.md`

- [ ] **Step 1: Hook.** On `gh stack submit`, run `gh stack view --json` in the input's `cwd`, take `.branches[].pr` where `state` is `OPEN` and the URL is in `jordanskole/maple`, and tell the session to start `/pr-shepherd <n> <n> …` (bottom to top) unless it already looks after that stack. `gh pr create` behaves as before. Print nothing if the lookup fails.
- [ ] **Step 2: Test it** with a stub `gh` and three inputs: `gh pr create`, `gh stack submit --auto --open` (all open PR numbers in order, merged ones left out), and `git status` (no output).
- [ ] **Step 3: Skill.** Accept several numbers as one stack, handled bottom to top in one loop that ends when all are merged or closed. For a stack:
  - fix a problem in the layer that owns the code, then `gh stack rebase` and `gh stack push`; never merge `main` into a layer;
  - narrow the force-push limit to: only through `gh stack`, only on this stack's branches, never on `main`;
  - if a rebase conflict needs judgment, abort and report.
- [ ] **Step 4: Answer AI findings.** Collect reviews by `github-actions[bot]` whose body starts with `<!-- ai-review:` and whose ids are not in `answered`. For each, check every finding against the code, fix it in the layer that owns it or decide not to, and post one comment that links the review and has the outcome table from `.claude/rules/workflow.md`. When a newer review by the same reviewer exists, answer the older one only where its findings are not repeated. Other bot comments are still skipped.
- [ ] **Step 5: Split requests.** For any PR, read the latest review by `github-actions[bot]` whose body starts with `<!-- ai-review:pr-reviewer`. If its `commit_id` is the current head and that first line is `<!-- ai-review:pr-reviewer split -->` (headings can come from the report, so do not go by them), split that PR into a stack along its seams with `gh stack`, keeping the original PR as one layer. Record the head as `splitHandledFor` so it is tried once.
- [ ] **Step 6: Read both files through** once against section 6 of the spec.

## After merging

- [ ] Open or update a PR that touches `packages/schema`. Expected: three reviews, with the schema one on Fable.
- [ ] Push to it again. Expected: the earlier reviews remain and new ones are added.
- [ ] Check a PR with no schema change. Expected: no schema review.
