# How agents work here

## Worktrees

- **Always work in a worktree, never the main checkout.** Several sessions run at once and would overwrite each other. A hook refuses Edit and Write calls there; it cannot see edits made through shell commands, so the rule covers those too. It applies to `CLAUDE.md` and these rules as well.
- A new worktree has no `node_modules` or `.env`. Run `npm ci`, and copy `.env.example` to `.env`.

## Superpowers

- **Always use the superpowers skills:** brainstorm, write the plan, implement test-first, then verify before saying it is done. Jordan approves the design and the plan before any code.
- **Give the full absolute path, including the worktree, whenever you present a spec or plan.** Jordan opens it from another terminal, where a relative path points at a different checkout.

## Stacked pull requests

- **Split work into a stack with `gh stack`, along its seams:** the schema first, then what derives from it, one workspace or layer at a time. The AI reviewer must be able to read every file in each PR. Split where an interface separates the parts, not at a line count.
- `gh stack` is a GitHub CLI extension: `gh extension install github/gh-stack`.
- Specs and plans go in their own PR at the bottom of the stack.
- Each PR passes CI on its own and holds only its own commits: no merge commits.
- Submit with `gh stack submit --auto --open`. Without `--open` the PRs are drafts, and drafts are not reviewed.
- Fix a problem in the PR that owns the code, then `gh stack rebase` and `gh stack push`.
- **Force-push only through `gh stack`, only on your own stack's branches, never on `main`.**

## pr-ping-pong

CI serves a review of every push, pr-shepherd returns every finding, and the two rally until Jordan merges. Each review is a new one on the PR's timeline; earlier ones stay.

- **If a review has a "Split this PR" section, split that PR into a stack.** It means the reviewer did not read every changed line, so part of the change is unreviewed.
- **Answer every finding of every review, nits and open questions included.** Check each one against the code, or the live service, before you accept or reject it. Fix it in the PR that owns the code.
- Post one comment per review, linking to it, with a table of every finding:

  | Finding | Outcome |
  | --- | --- |
  | `s3-store.ts`: `put` stores the unchecked input | **Fixed** in 2489205d, with a test. |
  | The registry says `payload` where the envelope says `data` | **Fixed in #27**, which renames it. |
  | Old-format events are skipped, not converted | **Not changed.** The bucket holds one test event, so there is nothing to convert. |

- A review that found nothing gets no table.
- **When a PR is done, pr-shepherd says so** in a comment that starts "✅ **Ready to merge** at `<commit>`". It posts one only when every review of that commit is in and answered, CI passes, nothing conflicts and nothing waits on Jordan. It is good to merge if that commit is still the PR's head; after another push, wait for the next one. The comment never approves or merges anything.
- The AI reviews are posted whole, not as comments on lines, so GitHub cannot thread replies under them: each table links to its review instead.

## The schema and the seams

- **Treat `packages/schema` with the utmost care.** Everything derives from it, and stored data and API clients depend on it. Make the smallest change that works, put it in its own PR, and check every consumer of what you changed.
- **No `unknown` and no `any`.** They hide a broken contract until it fails at runtime. Data we do not control, such as a fetch response, goes through a Zod schema in the expression that receives it: `Reply.parse(await response.json())`. Error callbacks (`.catch((error: unknown) => …)`) are the one exception, because JavaScript can throw anything.
- Lint rejects new `unknown`s and records the old ones in each workspace's `eslint-suppressions.json`. When you remove an old one, run `npm run lint --workspace=<name> -- --prune-suppressions` and commit the result. Never add to that file, or disable the rule in a comment, to get past lint. Run lint with `npm run lint` or inside a workspace: from the repo root, ESLint does not see those files.
