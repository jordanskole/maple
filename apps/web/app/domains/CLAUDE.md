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
| `chat` | Rooms, messages, threads, reactions and read markers |
| `calendar` | The household's agenda by day, its time zone panel, and the form that adds, changes and cancels appointments |
| `automations` | The automations list and the builder canvas |
| `team` | The household's people: the list, and the dialogs that add and manage them |
| `apps` | Connected apps: the Apps screen, where people disconnect the apps they allowed and parents register and remove them, and the page that asks a person whether an app may act for them |
| `connections` | Mail accounts a person connected (Gmail): the Connections screen, and the page Google sends the browser back to |
