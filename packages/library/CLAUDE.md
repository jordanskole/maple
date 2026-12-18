# @maple/library

The triggers and actions automations are built from, grouped into libraries. Design: `docs/superpowers/specs/2026-12-12-automation-library-design.md`.

- **A library is data plus functions**: `{ name, events, actions }` (`Library` in `@maple/schema`). No lifecycle, no base classes, no injection. Installing one is adding it to `libraries` in `src/index.ts`.
- **Every event and action has a `label`**, what people see instead of its type: short, in sentence case, and an action's starts with a verb ("Get the forecast").
- **An event** is something that can trigger an automation. `settings` is what a person fills in to use it (a time), `data` is what the event carries.
- **An action** has `params` (what a person fills in), maybe `filledParams` (what they must be once placeholders are filled, if less strict), `output` (what `run` returns) and `run(params, ctx)`. It may run more than once: pass `ctx.idempotencyKey` on to any service where that matters. Throw an `Error` whose message a person can read; it is shown in the run log.
- `wait` has no `run`: the reactor suspends the run itself (`handledByRunner`).
- **The builder's form comes from the schemas.** Give every field a `title` with `.meta()`, and `input: "time"` or `"timeZone"` where it applies. A time to wait is a number of milliseconds with `input: "duration"`: the form asks for a number and a unit. Use `.overwrite()`, never `.transform()`, which the form cannot read.
- Runs in the browser and on Lambda, so import only `@maple/schema` and `zod`, and use `fetch`.
- A type is written into every saved automation, so never rename one. A duplicate throws on load.
- **`calendar` and `chat` are written but not installed.** They are not in `libraries`, so nobody can pick their actions yet: the API doesn't put an automation in the rooms it posts to, so every post would be refused. Add them in the change that does.
- **The calendar's trigger is described but not installed.** `Calendar.Appointment.Confirmed` is defined, with data of ids only, but it is not in the `calendar` library's `events`: nothing emits it yet, and an installed trigger would let a parent save an automation that never runs. Add it in the change that first emits the event.
- **Every `output` field people may pick has a `title`**: it is the result's label for people (`resultFields` in `@maple/schema`).
- **`output` fields and event `data` fields are a stored contract**: saved automations name them in placeholders (`{{forecast.summary}}`), so only ever add one. Never rename or remove one, or change what it holds. The names a step may not have (`RESERVED_NAMES` in `@maple/schema`) are part of it: adding one breaks the steps already saved under it.
- **A setting's `format` is one of `SETTING_FORMATS`** (`@maple/schema`): a test refuses any other.
- **An action reaches the household only through `ctx.household`** (`HouseholdAccess` in `@maple/schema`): its time zone, its calendar and its chat. Count a day from `ctx.event.time`, never the clock, so a late or repeated run means the same day.
- **`postMessage` checks its limits twice**: the template when it is saved (`params`), and the filled text when it runs (`filledParams`, the same but for a message text that may be blank). A card's list is one template, split into items at its line breaks; what filled to nothing is left out (a heading, a text, a fact without a label or value, and the whole card if only dividers and empty lists remain), and the result is checked with `CardSchema`, so a quiet day still gets its message. When the message's text fills to nothing, the body is made from the card's own words, cut to a body's limit; when the card has none either, the step fails with "Nothing to post: the message came out empty". The filled list text is held to the template's 4,000 characters too.
- **`getAppointments` gives a ready-made `dateLabel` and `summary`** ("2 appointments on Friday, December 18", or "Nothing on the calendar for …") as well as `count` and `items`, so a message can say something on a quiet day without a condition. Its `time` reads "All day", "Time TBD" or "Continues" where there is no start time today.
- **`weather` uses Open-Meteo's free service**: no key, non-commercial use only, up to 10,000 calls a day. A commercial deployment needs their paid plan. The place a person types is sent to them.
- No network in tests.
