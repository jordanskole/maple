# @maple/library

The triggers and actions automations are built from, grouped into libraries. Design: `docs/superpowers/specs/2026-12-12-automation-library-design.md`.

- **A library is data plus functions**: `{ name, events, actions }` (`Library` in `@maple/schema`). No lifecycle, no base classes, no injection. Installing one is adding it to `libraries` in `src/index.ts`.
- **Every event and action has a `label`**, what people see instead of its type: short, in sentence case, and an action's starts with a verb ("Get the forecast").
- **An event** is something that can trigger an automation. `settings` is what a person fills in to use it (a time), `data` is what the event carries.
- **An action** has `params` (what a person fills in), `output` (what `run` returns) and `run(params, ctx)`. It may run more than once: pass `ctx.idempotencyKey` on to any service where that matters. Throw an `Error` whose message a person can read; it is shown in the run log.
- `wait` has no `run`: the reactor suspends the run itself (`handledByRunner`).
- **The builder's form comes from the schemas.** Give every field a `title` with `.meta()`, and `input: "time"` or `"timeZone"` where it applies. A time to wait is a number of milliseconds with `input: "duration"`: the form asks for a number and a unit. Use `.overwrite()`, never `.transform()`, which the form cannot read.
- Runs in the browser and on Lambda, so import only `@maple/schema` and `zod`, and use `fetch`.
- A type is written into every saved automation, so never rename one. A duplicate throws on load.
- **`calendar` is described but not installed.** `Calendar.Appointment.Confirmed` is defined, with data of ids only, but `calendar` is not in `libraries`: nothing emits the event until the calendar API exists, and an installed trigger would let a parent save an automation that never runs. Add it to `libraries` in the change that first emits the event.
- **`weather` uses Open-Meteo's free service**: no key, non-commercial use only, up to 10,000 calls a day. A commercial deployment needs their paid plan. The place a person types is sent to them.
- No network in tests.
