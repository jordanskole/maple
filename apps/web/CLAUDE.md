# @maple/web

TanStack Start (React 19) in **SPA mode**, with Chakra UI v3 and TanStack Query. It runs no server code; the shell is pre-rendered at build time, so nothing may touch `window` during render (create browser-only things in effects, as `SessionProvider` does).

## Commands

```bash
npm run dev        # vite dev on http://localhost:3000 (route tree regenerates on change)
                   # needs the local API and Postgres too: see below
npm run build      # vite build
npm run typecheck  # tsc --noEmit
npm run lint       # eslint .
```

**The dev server is not enough on its own.** The app loads your name and permissions from the API, even with the dev picker. "Run it" in the root `README.md` has the commands for both servers, which `.env` holds what, what each `VITE_IDENTITY_PROVIDER` needs, and what to do when it doesn't start.

## Layout

```
app/
  routes/            file-based routes; every page nests under the pathless _layout.tsx, except connect.tsx
    __root.tsx       ChakraProvider → ColorModeProvider → QueryClientProvider → SessionProvider
  routeTree.gen.ts   generated; do not edit
  router.tsx         getRouter()
  lib/               helpers shared by several domains (color mode, the identity provider, the API client, showing errors, the frame of a form in a dialog, a text field, a value to copy, DuckDB in the browser, and files private to a member)
  domains/           bounded contexts; read domains/CLAUDE.md
```

To add a page: create `routes/_layout.<name>.tsx`, compose domain components in it, and add a link in the `menu` domain. If the page is for some people only, wrap it in `RequirePermission` and show the link with the same permission, as Team does.

Data from our API goes through TanStack Query hooks (the `@maple/team` package, or a domain's own `hooks/` as in `automations`) that are given the session's API client in `routes/_layout.tsx` (or in `routes/connect.tsx`, the Allow page an app sends people to, which has no app shell). Never call `/v1` with a bare `fetch`: the client adds who is asking and handles a session that has ended.

## UI rules

- Chakra v3 compound APIs (`<Menu.Root>`, `<Menu.Item>`). Before building a component, check the `chakra-ui-builder` skill and the component decision tree.
- Keep style props minimal; rely on Chakra defaults and semantic tokens (`fg.muted`, `bg.subtle`).
- `<Stack direction="row">` / `<Stack direction="column">`, not `HStack` / `VStack`.
- One component per file, `export default function ComponentName()`.
- **Icons: Tabler only**, from `@tabler/icons-react` (`import { IconMessage } from "@tabler/icons-react"`). Do not add another icon set (no `react-icons`, no Lucide).
- Gate pages with `RequirePermission` and controls with `useSession().can(...)`, always with catalog permissions from `@maple/schema`.
