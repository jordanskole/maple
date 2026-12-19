# Layout domain

The app shell: a toolbar (menu toggle, app name, color mode, signed-in member) above a row of the sidebar and the page. Every page route nests under `routes/_layout.tsx`, which wraps it in `Layout`, except `routes/connect.tsx` (the `apps` domain), which has no shell. On a phone-width screen the sidebar starts closed, and closes when a link is chosen.
