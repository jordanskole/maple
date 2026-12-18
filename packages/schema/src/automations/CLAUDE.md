# Automations

An automation is data: one trigger event, with its settings, plus ordered actions. The XState machine is generated from that data.

## The config shape

```
{ trigger: { eventType: "Product.Subject.Verb", ...settings },
  actions: [{ order: 0, name?: "lowerCamelCase", action: { type: "lowerCamelCase", ...params } }, ...] }
```

A step's `name` (`STEP_NAME_PATTERN`; at most 40 characters; unique; not one of `RESERVED_NAMES`: `trigger` and `this`, which placeholders use, and a few kept back for what they may offer later) is what later steps call its result. It is optional: automations saved before names existed have none, and their steps cannot be used by a placeholder.

`AutomationConfigSchema` checks the shape; `validateAutomationConfig` also checks, against the registries it is given, that the trigger and each action are registered and that their settings and params pass their schemas. It returns `{ ok, config }`, with every default filled in, or `{ ok: false, issues }`, and never throws. The builder's Save button, the API and the runner all make this same check.

## Placeholders

A string param may hold `{{trigger.field}}`, `{{stepName.field}}` and `{{#each path}}…{{/each}}` (`placeholders.ts`). `validateAutomationConfig` checks every string in a step's params at save: the syntax, and that each path is a result of the trigger (its event's `data`, plus `time`) or of a step with a lower `order` (not an earlier position in the list) that has a name and an `output`. `results.ts` has the walk: `resultFields(schema)` lists a schema's fields, `availableResults(config, registries, order)` what a step at `order` may use (the builder's "Insert a result" menu reads it too), `itemFieldsAt` what `this` is at a place in a text, and `placeholderIssues` the messages. `renameInTemplate` follows a renamed step. A nullable or optional field is accepted at save; it fails at run time if it has no value. There is no way to write a literal `{{`, and the runner checks a stored version again at each run, so one saved with `{{` before this check fails its run. Inside `#each`, `this` is an item of the list: a list of strings has `items: []` and `{{this}}` is a string; `{{this.x}}` is then refused.

**What placeholders name is a stored contract**, because saved automations name it:

- The fields of an action's `output` and of an event's `data` are only ever added. Renaming or removing one, or changing a value to a list, breaks every saved automation that uses it.
- Adding a name to `RESERVED_NAMES` breaks the steps already saved under it.

A result, an event's data and a step's params are plain JSON (`ResultValueSchema`, `ResultObjectSchema`). How a placeholder's value goes into a setting is the setting's `format`, one of `SETTING_FORMATS` (`json-schema.ts`).

Planned extension: await (wait for an event such as an approval), condition and retry steps. They will add step kinds without reshaping `{ trigger, actions[] }`.

## Naming

- Event types: `Product.Subject.Verb`, each segment PascalCase (`Mail.Dates.Extracted`). Enforced by `defineEvent`.
- Action types: lowerCamelCase (`sendEmail`). Enforced by `createRegistries`.
- Every action names the catalog permission its author needs (`src/identity/permissions.ts`).

## Libraries

A `Library` is `{ name, events, actions }`: data plus functions, nothing else. This folder defines the format (`library.ts`); the ones Maple ships are in `@maple/library`. `createRegistries(libraries)` collects them and throws on a duplicate type, or on an action that could not run.

- Every event and action has a `label`, what people see: short, in sentence case, and an action's starts with a verb. `createRegistries` throws on a blank one. The app shows it instead of the type.
- An event (`defineEvent`) has `data`, what the event carries, and may have `settings`, what a person fills in to use it as a trigger.
- An action (`defineAction`) has `params`, and either `run` with an `output` schema, or `handledByRunner` when the reactor does it itself (`wait`). `params` is what may be saved, and must accept its own output, because the runner fills that and parses it again. The runner checks the filled params with `filledParams` if the action has one, so a text that must be written may still fill to nothing.
- Test-only entries never go in a shipped library: the runner keeps its own (`apps/durable-functions/src/test-entries.ts`), and unit tests build theirs (`test-fixtures.ts`).

The machine has a `failed` final state, reached from any action state on `{ type: "action.failed", error }`; the error is kept in `context.error`.

## The machine

- `automationMachineTemplate` (`setup()`) is static: the guards and actions any machine may use.
- `createMachineConfig(config)` produces the topology `idle → action_0 → … → done`; each action state advances on `action.completed`.
- `getStepForState(state, config)` maps a state back to its step: the action, and the name later steps use.
- All of a run's state lives in the machine's context. The runner (`apps/durable-functions`) runs these machines.
