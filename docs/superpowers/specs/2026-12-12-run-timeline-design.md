# A run as a timeline

Status: the design was agreed with Jordan in chat on 2026-12-12; this is it written down.

## Why

The run log shows a run's actions as a plain list. It doesn't read as a sequence, and it doesn't say what started the run, although the log records it. Jordan asked for Chakra's Timeline component.

## What it looks like

Each run stays a row that opens and closes, the newest one open. Inside it:

```
▾ Sat, Dec 12, 12:54 PM   [done]

  (▶)  Started by hand                    12:54 PM
   │
  (✓)  getForecast                        2.7s
   │   Southfield, Michigan: high 9°, low -3°, …
   │   Show details
   │
  (◌)  wait                               running since 12:54 PM
   │
  (·)  getForecast                        pending
```

- **Start:** "Started by hand" or "Started on schedule", with the time. A trigger we have no words for shows its type: "Started by Maple.Test.Triggered".
- **Actions:** one step each, in order, with its result or error under it as now, "Show details" included.
- **State:**

  | State | Icon | Text beside the name |
  | --- | --- | --- |
  | done | check, green | how long it took |
  | failed | cross, red | `failed`, then how long it took |
  | running | spinner, blue | `running since 12:54 PM` |
  | pending | dot, gray | `pending` |

  The state is never shown by color alone: the check has the label "done", and the others are written out.
- **A failure that belongs to no action** (an invalid config, for example) gets its own red step, "Run failed", with the reason. It comes after the actions that ran and before those that didn't.

## Goals

- The same information as today, plus what started the run.
- Read in order by a screen reader: the timeline is an ordered list.
- Fits a phone: a long result wraps, and details scroll inside their box.

## Not in this change

- The list of runs: a timeline inside a timeline would be hard to read.
- The API, the schema and the runner. Everything needed is already in `AutomationRun`.
- The status badge on a run's row and in the automations list.
- How an action's result looks (`ActionResult`).

## Approaches

1. **Chakra's `Timeline` inside each run's row (chosen).** The parts exist in the version we have, and the rows keep 50 runs short.
2. **One timeline for the whole log.** A result would then need a second level inside each step.
3. **Our own list with a line down the side.** No gain over Chakra's.

## My calls

- Size `md`, variant `subtle`: quiet icons, since most steps are green.
- Icons come from Tabler, as everywhere in the app. The spinner is Chakra's.
- No "Finished" step: the row's badge says it.
