# Automations

An automation is data: one trigger event plus ordered actions. The XState machine is generated from that data.

## The config shape

```
{ trigger: { eventType: "Product.Subject.Verb" },
  actions: [{ order: 0, action: { type: "lowerCamelCase", ...params } }, ...] }
```

`AutomationConfigSchema` checks the shape; `validateAutomationConfig` also checks that the trigger and each action are registered and that each action's params pass its schema. It returns `{ ok, config }` or `{ ok: false, issues }` and never throws. The same check applies at every boundary: the builder's Save button now, and the API, the database and the runner later.

Planned extension: await (wait for an event such as an approval), condition and retry steps. They will add step kinds without reshaping `{ trigger, actions[] }`.

## Naming

- Event types: `Product.Subject.Verb`, each segment PascalCase (`Mail.Dates.Extracted`). Enforced by `defineEvent`.
- Action types: lowerCamelCase (`sendEmail`). Enforced by `createActionRegistry`.
- Every action names the catalog permission its author needs (`src/identity/permissions.ts`).

## Registries

`eventRegistry` and `actionRegistry` ship **empty on purpose**: nothing is defined yet. Register events and actions by adding `defineEvent`/`defineAction` entries to the arrays passed to `createEventRegistry`/`createActionRegistry`. Duplicate types throw. Tests build their own registries (`test-fixtures.ts`) and pass them to `validateAutomationConfig`; never register test entries in the shipped registries.

## The machine

- `automationMachineTemplate` (`setup()`) is static: the guards and actions any machine may use.
- `createMachineConfig(config)` produces the topology `idle → action_0 → … → done`; each action state advances on `action.completed`.
- `getActionForState(state, config)` maps a state back to its action.
- All of a run's state lives in the machine's context. Nothing runs these machines yet; the runner comes in a later pass.
