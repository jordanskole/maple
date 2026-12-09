# Domains

`apps/web/app/domains/` is organised by domain-driven design. Each folder is a bounded context that could be lifted into its own package.

## Shape

```
domains/<name>/
  CLAUDE.md   what this domain owns, key concepts, boundaries
  index.ts    the public exports; other code imports only from here
  hooks/      React hooks and providers scoped to this domain
  ui/         components scoped to this domain
  api/        data fetching and calls to services
```

Add `hooks/`, `ui/` and `api/` only as a domain needs them.

## Rules

- A domain imports only from `~/lib`, `@maple/*` packages, and other domains' `index.ts`. Never reach into another domain's files.
- Shared helpers used by several domains go in `~/lib`.
- Route files in `app/routes/` compose domain components and contain no domain logic.

## Domains

| Domain | Owns |
| --- | --- |
| `layout` | The app shell |
| `menu` | Sidebar navigation |
| `identity` | The signed-in member, sign-in picker, permission gating |
| `chat` | The family conversation |
| `automations` | The automations list and the builder canvas |
| `matrix` | The seam to our Matrix homeserver; for now only the dev-only `/dev/matrix` probe |
