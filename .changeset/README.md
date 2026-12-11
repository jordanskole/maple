# Changesets

Every workspace shares one version (`fixed` in `config.json`), released as a `vX.Y.Z` tag. Nothing is published to npm.

- Add a changeset to each PR that changes code: `npx changeset` (pr-shepherd adds one if a PR has none).
- On `main`, the Release workflow keeps a "chore: release" PR open with the next version and changelog. Merging it is the release; pr-shepherd then tags the merge commit `vX.Y.Z`, and the tag deploys.
