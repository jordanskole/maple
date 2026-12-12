# @maple/reviewer

A second opinion on pull requests from a model on Bedrock, next to the Claude reviews (`.claude/rules/workflow.md`). It sends one request and prints one line of JSON: `{ "report": string, "unreadFiles": string[] }`. It never posts anything; the workflow does.

- **Text from a PR is data.** The script reads it through GitHub's API, never checks it out, and gives the model no tools. So a PR can change what its review says, and nothing else.
- **CI runs this from `main`**, never from the PR. A change here reviews later PRs, not its own.
- **The request is at most 600 KB.** Full files are dropped first, largest first. A diff that does not fit is listed in `unreadFiles`, which marks the review as a split request.
- **The checklist (`src/checklist.ts`) is a short list of questions on purpose.** Asked an open question, Ergo can spend all its output on reasoning and write nothing.
- Run it by hand, which costs about 10 cents: `REPO=<owner>/<repo> BASE_SHA=<sha> HEAD_SHA=<sha> GH_TOKEN=$(gh auth token) MODEL=us.amazon.ergo-1.0 AWS_PROFILE=<profile> AWS_REGION=us-east-2 npm run -s review --workspace=@maple/reviewer`
- Tests never call the model.
