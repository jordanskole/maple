# Automations

An automation is data: one trigger event, with its settings, plus ordered actions. The XState machine is generated from that data.

## The config shape

```
{ trigger: { eventType: "Product.Subject.Verb", ...settings },
  actions: [{ order: 0, action: { type: "lowerCamelCase", ...params } }, ...] }
```

`AutomationConfigSchema` checks the shape; `validateAutomationConfig` also checks, against the registries it is given, that the trigger and each action are registered and that their settings and params pass their schemas. It returns `{ ok, config }`, with every default filled in, or `{ ok: false, issues }`, and never throws. The builder's Save button, the API and the runner all make this same check.

Planned extension: await (wait for an event such as an approval), condition and retry steps. They will add step kinds without reshaping `{ trigger, actions[] }`.

## Naming

- Event types: `Product.Subject.Verb`, each segment PascalCase (`Mail.Dates.Extracted`). Enforced by `defineEvent`.
- Action types: lowerCamelCase (`sendEmail`). Enforced by `createRegistries`.
- Every action names the catalog permission its author needs (`src/identity/permissions.ts`).

## Libraries

A `Library` is `{ name, events, actions }`: data plus functions, nothing else. This folder defines the format (`library.ts`); the ones Maple ships are in `@maple/library`. `createRegistries(libraries)` collects them and throws on a duplicate type, or on an action that could not run.

- Every event and action has a `label`, what people see: short, in sentence case, and an action's starts with a verb. `createRegistries` throws on a blank one. The app shows it instead of the type.
- An event (`defineEvent`) has `data`, what the event carries, and may have `settings`, what a person fills in to use it as a trigger.
- An action (`defineAction`) has `params`, and either `run` with an `output` schema, or `handledByRunner` when the reactor does it itself (`wait`).
- Test-only entries never go in a shipped library: the runner keeps its own (`apps/durable-functions/src/test-entries.ts`), and unit tests build theirs (`test-fixtures.ts`).

The machine has a `failed` final state, reached from any action state on `{ type: "action.failed", error }`; the error is kept in `context.error`.

## The machine

- `automationMachineTemplate` (`setup()`) is static: the guards and actions any machine may use.
- `createMachineConfig(config)` produces the topology `idle → action_0 → … → done`; each action state advances on `action.completed`.
- `getActionForState(state, config)` maps a state back to its action.
- All of a run's state lives in the machine's context. The runner (`apps/durable-functions`) runs these machines.
