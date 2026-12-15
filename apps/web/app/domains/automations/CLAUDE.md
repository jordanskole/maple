# Automations domain

The automations list, one automation's page with its run log, and the canvas that makes a new one.

- **Data**: `api/client.ts` holds every call to the API, through the session's client, which `AutomationsProvider` gets in `routes/_layout.tsx`. `hooks/queries.ts` reads and `hooks/mutations.ts` changes; a change refetches everything under `["automations"]`, ignores a second click while the first is on its way, and shows a failure as a toast.
- **List** (`/automations`): needs `read:automation@household`; "New automation" needs `create:automation@household`.
- **Automation page** (`/automations/$id`): what it does, its switch, "Run now" (schedules only) and its runs. The runs are refetched every 3 seconds while one is in progress, and for 15 seconds after "Run now". Times are in the automation's own time zone. A run opens to a timeline (`RunTimeline`): what started it, then each action. An action shows `output.summary` when it has one.
- **Show a trigger or action by its label** (`labelOf` in `hooks/describe.ts`), never its type. One the libraries don't have (an older one, or a test one) shows its type, and never throws.
- Component tests render the pages with `ui/testApp.tsx`: the real session, API client and router over a fake server.
- **Canvas** (`/automations/new`): React Flow (`@xyflow/react`). A trigger card, one card per action, and an "Add action" card, each a real button. Picking a trigger or action (`PickerPanel`, which lists the `registries` of `@maple/library`) opens its settings straight away; clicking a card opens them again.
- **Settings forms are made from the schemas** (`hooks/settingsFields.ts` reads `z.toJSONSchema`): text, number, duration (milliseconds, entered as a number and a unit and shown in words, `hooks/durations.ts`), choice, multiple choice, time and time zone. A library ships no React. A type with no input throws, and a test checks that every shipped trigger and action can be shown.
- **The draft** lives in `useAutomationDraft` and is checked with `validateAutomationConfig` on every change; Save is enabled only when the name is set and the config is valid. What is wrong shows on the card it belongs to.
- **A save that may have worked** (`mayHaveWorked`: no usable answer, or a 5xx) keeps the draft, says so above the canvas and turns Save into "Save again", because saving twice makes two automations.
