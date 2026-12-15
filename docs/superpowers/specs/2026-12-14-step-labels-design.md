# Labels for triggers and actions, and waits in plain words

Status: the design was agreed with Jordan in chat on 2026-12-14; this is it written down.

## Why

The app shows triggers and actions by their code names: `Core.Schedule.Fired`, `getForecast`, `wait`. Those are names for code, not for people. A wait is also shown and entered in milliseconds: "60000", rather than "1 minute". Jordan asked for a label on every trigger and action, shown in the app.

## What changes

**1. Every trigger and action has a label.**

| Code name | Label |
| --- | --- |
| `Core.Schedule.Fired` | On a schedule |
| `getForecast` | Get the forecast |
| `wait` | Wait |

- `label` is required on `defineEvent` and `defineAction`, beside `description`. The compiler refuses one without it, and `createRegistries` throws on a blank one.
- The app shows the label wherever it now shows the code name:
  - the pickers
  - the canvas cards
  - the settings panel's title
  - the automation's page
  - the run timeline
- The code name is still what gets saved and logged. Nothing stored changes, so existing automations and runs get labels too.
- A type the libraries don't have, from an older automation or a test, still shows its code name and never throws.
- A label is short and in sentence case. An action's label starts with a verb.

**2. Waits in plain words.**

- The automation's page and the canvas card say "1 minute", "90 seconds" or "2 hours", using the largest unit that divides the time exactly. Anything that isn't a whole number of seconds shows in seconds, such as "1.5 seconds".
- The builder asks "How long" as a number plus a unit: seconds, minutes or hours. Like the shown text, it opens in the largest unit that fits exactly, and in minutes when empty.
- A wait is still saved as `durationMs`. The form converts, so the schema, the API and the runner don't change.
- The form learns this from the schema: `.meta({ input: "duration" })` on a number of milliseconds, just as `input: "time"` works today. A library still ships no React.

## Goals

- People see words, not code, anywhere they build or read an automation.
- A new library can't ship a trigger or action without a label.
- No change to what is stored, the API or the runner.

## Not in this change

- Letting a person name a step themselves, such as "Check Grandma's town". That would be stored in the config, so it's a schema change of its own.
- Labels for setting values. Select options are already capitalized.
- Translations.
- Renaming any type. A type is written into every saved automation.

## Approaches

1. **The label lives on the definition in the library (chosen).** Each library brings its own words, so a new library needs no change to the web app. This fits the plan for installable libraries.
2. **A map from type to label in the web app.** Each new library would then need a web change, and a missing label would show only at run time.
3. **Derive words from the code name** ("get forecast"). It costs nothing, but reads like code and can't say "On a schedule".

## How it ships

A `gh stack` of four PRs:

1. This spec and the plan.
2. `label` in `@maple/schema` and on every trigger and action, including the runner's test-only entries.
3. The web app shows the labels.
4. Waits in plain words: the duration input, the shown text, and wait's schema metadata.

## My calls

- Labels: "On a schedule", "Get the forecast" and "Wait". The test-only entries are "Test run", "Write a note" and "Always fail".
- When a trigger has no words of its own, a run's start says "Started by <label>". The schedule keeps "Started by hand" and "Started on schedule".
- `createRegistries` checks for a blank label rather than `defineEvent`, because it already checks actions' names there.
- Two entries may share a label. Checking for that waits until there are more libraries.
- Wait's field is titled "How long". An empty one says "Enter a value", like every other field, and 0 says "Enter a time longer than 0".
- The picker shows the label and the description, not the code name.
