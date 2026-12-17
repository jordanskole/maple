# A second-opinion reviewer on Bedrock

Status: approved by Jordan, 2026-12-12. Changed the same day, with Jordan's approval, after the quality check: the model is Kimi K3.1, not Ergo. See "What the quality check showed".

## Why

Every AI review runs on Claude, on Jordan's subscription. Jordan wants reviews to run through Amazon Bedrock and to be able to use other vendors' models. Claude 5 is not available to the project on Bedrock yet, but other vendors' models are.

A different model may also catch things Claude misses. This adds a review by another model next to the Claude ones and compares them, to decide whether it can replace the main Claude review.

## What a trial showed

Ergo reviewed the first version of #31, which had two real bugs (a missing permission check and a race). With a checklist prompt it found both in four runs out of four, for about 7 cents and under a minute each. With an open-ended prompt it spent its 40,000-token limit on reasoning and wrote nothing, eight times out of eight.

The checklist was written knowing those bugs, so this shows that the approach works, not how good it is.

## What the quality check showed

The script ran on five merged PRs (#27, #29, #30, #32, #34), at the version their first review read, and every finding was checked against the code. #31 was run as a control.

| | Ergo 1.0 | Kimi K3.1 | GLM 5 | DeepSeek V3.2 |
| --- | --- | --- | --- | --- |
| Runs of the five PRs | 1 | 3 | 2 | 2 |
| Finished every review | No: #30 used 80,000 output tokens twice and wrote nothing | Yes | Yes | Yes |
| Wrong findings | 3 of 6 | 8 of 18 | mostly "no problems" | mostly vague or wrong |
| #31's race | found in most runs | 3 of 3 | 1 of 2 | 1 of 2 |
| #31's missing permission check | found in most runs | 1 of 3 | 0 of 2 | 0 of 2 |
| Cost a review | about 30 cents | about 30 cents | 3 to 5 cents | 2 to 3 cents |

- **Kimi K3.1 was chosen.** It never ran out of room, and it found two real bugs that nobody had noticed (#52 and #54).
- **It varies from run to run, and 4 in 10 of its findings were wrong.** Every wrong one was a guess about code it was not sent. If that becomes a nuisance, the next step is read-only tools, so it can look.
- **The checklist was changed after #32's first run**, to say that a PR may be one layer of a stack and that lockfiles are left out. #32 is one of the five, so its result flatters the checklist a little.

## Approaches considered

| Approach | For | Against |
| --- | --- | --- |
| **One direct call to Bedrock** (chosen by Jordan) | Nothing for text in a PR to misuse: the model has no tools. Cheap and simple. Another model is a name change. | Sees only what it is sent |
| Claude Code on Ergo, through a proxy | Reuses the review skills | A proxy to maintain; the skills are open-ended, which is where Ergo got stuck |
| A Strands agent with read-only tools | Can explore the repo | The most code. Worth another look if the direct call misses things for lack of context |

## Goals

- An advisory second-opinion review on each PR that changes TypeScript source or `packages/schema`, added as a new review on every push, like the others.
- No stored AWS key.
- Text in a PR can affect only what the review says.
- Changing the model is a change of one setting and one IAM permission.

**Not goals:** blocking merges, replacing a Claude review yet, reviewing PRs that change only docs or workflows, using several vendors at once.

**It has failed if** it adds noise that costs more time to answer than its findings save.

## Design

### 1. The review script: `packages/reviewer` (`@maple/reviewer`)

A small private workspace, so the repo's lint, types, tests and "parse outside data with Zod" rule apply.

It sends one Converse request holding, in order:

1. the checklist;
2. the repo's rules (`start-here.md`) and the `CLAUDE.md` of each changed workspace, from `main`;
3. the PR's own diff;
4. the full text of each changed file at the PR's head.

Parts 3 and 4 are marked as data, not instructions. Lockfiles and generated files are left out.

- **Size.** The request is capped at 600 KB, roughly 150,000 tokens. Full files are dropped first, largest first. If the diff itself does not fit, the files left out are reported as unread, which marks the review as a split request as it does today.
- **Output.** At most 30,000 tokens, reasoning included, with reasoning effort `medium`. Kimi used 5,000 to 13,500 in the quality check. If the model runs out of room, even partway through its answer, the script discards that and tries once more at `low`. If that fails too, the job fails and nothing is posted.
- **Result.** The same two fields the Claude reviews return: `report` and `unreadFiles`.

The checklist asks about concurrency, permissions, what a half-finished failure leaves behind, unparsed input, contracts between parts, deployment needs, and tests that would not catch a break. It asks for under 600 words, a file, a line and a failing sequence for each finding, and a list of what could not be checked.

### 2. Signing in to AWS

`GitHubDeployStack` already holds GitHub's sign-in provider. It gains a second role that:

- can be assumed only by this repository's pull request runs. GitHub gives forks no such sign-in;
- may only call `bedrock:InvokeModel`, and only on Kimi K3.1 through its US inference profile;
- is kept apart from the deploy role, which does not change.

Jordan deploys this stack by hand, as today, and sets the repository variable `AWS_REVIEW_ROLE_ARN`.

Someone who can push to this repository could edit the workflow to call that model for something else. That is the most the role allows.

### 3. Workflows

- **`publish-review.yml`**: today's posting job, moved out of `ai-review.yml` so both kinds of review share it, with its checks and tests. The title line names the model instead of always saying "Claude Code".
- **`bedrock-review.yml`**: one job runs the script, and has the AWS role and a read-only GitHub token. It checks out `main`, never the PR, and reads the PR's files through GitHub's API as data. The posting job has no AWS access.
- **`review.yml`**: one more job, "second opinion", when `scope` says the PR touches TypeScript source or the schema.

Because the script comes from `main`, a PR that changes it is reviewed by the old version. The workflow files do not: for a branch of this repository, GitHub runs the PR's own copy. So the real limit on a PR is what the AWS role allows, not where the script comes from.

pr-shepherd needs no change: it answers every review that has our marker. It acts on split requests only from the main Claude reviewer, so one from this reviewer is shown but not acted on.

### 4. Comparing

After 15 reviewed PRs or two weeks, whichever comes later, go through the outcome tables on those PRs and count, for the second opinion and for the main Claude review:

- findings that led to a fix, and how many of those the other one missed;
- findings that were wrong;
- cost per review.

It is a candidate to replace the main Claude review if it led to at least as many fixes without a larger share of wrong findings. Jordan decides. Before a replacement, it would also have to cover PRs that change only workflows or docs.

## Cost

About 30 cents a review in the quality check, at $4.40 per million input tokens and $22 per million output (from third-party price lists; AWS's price API did not list the model). The limits cap one request at about $1.35, and a retry at twice that. A stack of five code PRs costs about $1.50 a push.

## Order

1. This spec and the plan.
2. `packages/reviewer`.
3. The AWS role.
4. The shared posting workflow and `bedrock-review.yml`.
5. The job in `review.yml`, as a separate PR once the others are on `main`, the role is deployed and the variable is set. Before that it could only fail.

## Checks

- **Script:** unit tests for what is sent, what is dropped when it is too big, the retry, and an answer with no text. Tests never call the model.
- **Role:** a CDK test for who can assume it and what it may do.
- **Posting:** the existing tests pass from the new file.
- **Quality, before step 5:** done; see "What the quality check showed".
- **Live:** the first real PR gets one second opinion, a second push adds another, and a docs-only PR gets none.

## Left to the builder

The exact checklist wording, the file layout inside `packages/reviewer`, and the names of the role and its output.
