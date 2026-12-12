# @maple/web

TanStack Start (React 19) in **SPA mode**, with Chakra UI v3 and TanStack Query. It runs no server code; the shell is pre-rendered at build time, so nothing may touch `window` during render (create browser-only things in effects, as `SessionProvider` does).

## Commands

```bash
npm run dev        # vite dev on http://localhost:3000 (route tree regenerates on change)
                   # needs the local API and Postgres too: npm run db:up, npm run dev -w @maple/functions
npm run build      # vite build
npm run typecheck  # tsc --noEmit
npm run lint       # eslint .
```

## Layout

```
app/
  routes/            file-based routes; every page nests under the pathless _layout.tsx
    __root.tsx       ChakraProvider → ColorModeProvider → QueryClientProvider → SessionProvider
  routeTree.gen.ts   generated; do not edit
  router.tsx         getRouter()
  lib/               helpers shared by several domains (color mode, the identity provider and the API client)
  domains/           bounded contexts; read domains/CLAUDE.md
```

To add a page: create `routes/_layout.<name>.tsx`, compose domain components in it, and add a link in the `menu` domain.

## UI rules

- Chakra v3 compound APIs (`<Menu.Root>`, `<Menu.Item>`). Before building a component, check the `chakra-ui-builder` skill and the component decision tree.
- Keep style props minimal; rely on Chakra defaults and semantic tokens (`fg.muted`, `bg.subtle`).
- `<Stack direction="row">` / `<Stack direction="column">`, not `HStack` / `VStack`.
- One component per file, `export default function ComponentName()`.
- **Icons: Tabler only**, from `@tabler/icons-react` (`import { IconMessage } from "@tabler/icons-react"`). Do not add another icon set (no `react-icons`, no Lucide).
- Gate pages with `RequirePermission` and controls with `useSession().can(...)`, always with catalog permissions from `@maple/schema`.
