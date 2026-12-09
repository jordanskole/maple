# Automations domain

The automations list and the new-automation canvas.

- **List** (`/automations`): `useAutomations()` over `api/listAutomations`, which returns `[]` until an API exists. Needs `read:automation@household`; "New automation" needs `create:automation@household`.
- **Canvas** (`/automations/new`): React Flow (`@xyflow/react`). A trigger node, one node per action, and an "Add action" node. Clicking the trigger or "Add action" opens `PickerPanel`, which lists `eventRegistry` / `actionRegistry` from `@maple/schema`. The registries hold only `wait` for now (the runner's test entries never reach them); with an empty registry the panels say "No triggers defined yet" / "No actions defined yet".
- **The draft** lives in `useAutomationDraft` as an `AutomationConfig` in progress and is checked with `validateAutomationConfig` on every change; Save is enabled only when the name is set and the config is valid. Once events and actions are registered, the pickers and Save work without changes here.
- `api/createAutomation` is a stub that throws until an API exists.
- Action params editing is not built yet: actions are added with only their `type`.
