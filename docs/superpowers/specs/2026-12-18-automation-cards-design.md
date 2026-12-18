# Automation cards design

## Why

Automations can't do anything useful inside the household yet. The only shipped action fetches a forecast, and nothing can use what it returns. Jordan wants automations that tell the family things in chat: a message each morning saying what's on that day, and later a reminder `n` days before an appointment. Both need two things that don't exist: an action that posts a message, written as a card, and a way for one step to use an earlier step's result.

This is the first of three changes. It comes first because both of Jordan's examples need it, and the morning message works with the schedule trigger that already exists.
1. **This change:** step results in settings, cards, an automation as a chat author, "Post a message" and "Get the day's appointments".
2. Calendar triggers: "an appointment is coming up" (`n` days before) and "an appointment is added".
3. The API publishes events (a message posted, webhooks), which unlocks message triggers and outside callers such as Apple Shortcuts.

## Goals

- A person can build "Morning brief": Schedule at 7:00 → Get the forecast → Get the day's appointments → Post a message to "Family" with a card they wrote, using both results.
- The card shows in chat, under the automation's name, and looks at home in the app.
- A placeholder that points at nothing is caught when the automation is saved, not when it runs.
- A retried step never posts the same message twice.

## Non-goals

- The calendar triggers and API events (changes 2 and 3).
- Buttons or inputs on cards (Adaptive Cards' `Action.*`). Cards are read-only for now.
- Expressions in placeholders (math, conditions, formatting functions). The only things allowed are paths and `#each`.
- Posting anywhere but Maple chat (Teams, Slack, email).
- Cards from people, or written by agents. A person's message is posted without its card: the API has no field for one, and chat drops it. The format isn't tied to automations, so chat keeps a card an agent sends, but nothing makes an agent send one yet.

## Anti-goals

- A template language that can run code, or reach anything except the run's own trigger and step results.
- A card format so big that a kiosk or phone screen can't render all of it. Every block must be renderable everywhere.
- A message that shows up empty or broken on a screen that doesn't know about cards.

## Approaches

**How a step uses earlier results.**
- **A. Placeholders in any text setting (chosen).** `Good morning! {{forecast.summary}}` works in every action's text settings. The runner fills them in just before the step runs. This is how Prior Art did it, with `{{name}}` against the trigger's data only. We extend it to step results and lists.
- B. Linked fields: a setting is either a value or a typed link to one earlier output. Stricter, but the builder UI is heavier, and text can't mix with values.

**Card format.**
- **A. A small format of our own, shaped like Adaptive Cards (chosen).** Five block types, rendered with Chakra in chat, and later on a kiosk or phone.
- B. Adaptive Cards in full, with their renderer. Too big, it doesn't use Chakra, and every new screen would have to support all of it.

**Who posts.**
- **The automation itself (chosen by Jordan).** A third kind of chat author besides people and agents. The alternatives were one shared "Maple" agent (every automation under one name), and the automation's author (it would look as if they typed it).

## Design

### 1. Step names and placeholders (`@maple/schema`, `automations/`)

**Step names.** An action entry gains a `name`: `{ order, name, action }`. It is lowerCamelCase, unique within the automation, and not `trigger`. The builder fills it in from the action type (`forecast`, `appointments`, then `appointments2`) and lets the person change it. Existing automations have no names; `AutomationConfigSchema` accepts a missing name and treats the step as unreferenceable. *My call:* optional rather than a migration, since config versions are immutable rows.

**Placeholders.** In any string param, `{{path}}` stands for a value from the run:
- `trigger.<field>` is the trigger event's `data` (and `trigger.time`, the event's time).
- `<stepName>.<field>` is the output of an earlier step with that name.
- Paths are dot-separated field names. No indexing, no expressions.

**Lists.** `{{#each <path>}} … {{/each}}` repeats its contents once per item. Inside it, `{{this.<field>}}` is the item (`{{this}}` for a list of strings). They can nest. *My call:* this one block form, nothing like `#if`. An empty list renders nothing, and a card or message can't say "nothing today" unless a later change adds that. See open question in "Left to the builder".

**Values.** A string, number or boolean is inserted as text. Numbers use the default JS form. *My call:* a param marked as Markdown in its schema (`.meta({ format: "markdown" })`) gets each inserted value escaped, so an appointment called `*Dentist* [x](y)` shows as typed; other params (such as getForecast's `place`) get the value raw. In the `list` block's item template a value's own newlines become spaces, so one value never splits into two items. A missing value, `null`, an object or a list outside `#each` is an error at run time (the step fails, saying which placeholder). *My call:* fail loudly rather than leave the placeholder as typed (Prior Art's choice), because a family message with `{{forecast.summary}}` in it is worse than a failed run you can see in the run log.

**Checks at save.** `validateAutomationConfig` already checks params against each action's schema. It now also:
- parses every placeholder in every string param, and rejects bad syntax;
- checks that each path's first part is `trigger` or the name of an *earlier* step, and that the rest exists in that event's `data` schema or that action's `output` schema (walked with `z.toJSONSchema`, which the builder already uses for settings);
- checks that `#each` points at an array, and `{{x}}` at a string, number or boolean.

Each failure is an issue like `Step 3 "Post a message": {{forecast.sumary}} isn't a result of "Get the forecast"`. Params that aren't strings (numbers, enums, booleans) can't hold placeholders: their schemas reject the text, as they do today.

**Filling at run time.** A new pure function in `@maple/schema`, `fillPlaceholders(params, scope)`, returns the params with every string filled in, or throws a `PlaceholderError` naming the placeholder. The scope is `{ trigger, ...outputsByStepName }`. The reactor:
1. keeps each step's output by name as it goes (it already has `output`);
2. before running a step, fills its params, then parses them with the action's `params` schema (so a filled value must still pass, such as a length limit);
3. treats a fill or parse failure as that action failing, logged with the message.

Filling happens inside the `ctx.step` callback so a replay gives the same params. It is pure and deterministic, so this costs nothing.

### 2. Cards (`@maple/schema`, `chat/`)

`card.ts` defines `CardSchema`:

```
{ v: 1, blocks: Block[] }   // 1 to 50 blocks
Block =
  | { type: "heading", text }             // up to 200 characters
  | { type: "text", text }                 // Markdown, the chat subset, up to 4,000
  | { type: "facts", facts: { label, value }[] }   // 1 to 20 rows
  | { type: "list", items: string[] }      // 0 to 50 items, Markdown each
  | { type: "divider" }
```

Shaped like Adaptive Cards' `TextBlock` (heading and text), `FactSet` (facts) and a list, so the idea carries over. It doesn't use their names or JSON. `v` lets the format grow. The whole card, as JSON, fits in 16,000 characters.

**On a message.** `MessagePostedDataSchema` gains an optional `card`. Chat rule: fields are only ever added, so this fits. `body` stays required and is the plain-text fallback: notifications, the room list preview, search, and any screen that doesn't know about cards. `foldChatEvents` carries `card` onto `ChatMessage`.

**Writing a card with placeholders.** The "Post a message" action takes the card as settings. A list block whose items come from a list result is written with `#each` inside its one item template. *My call:* the `list` block in *params* has `items: string` (one template, usually `{{#each appointments.items}}…{{/each}}`), and the action splits the filled text into items on newlines before saving the card. This keeps every placeholder inside a string. The saved card has a real `items` array.

### 3. The automation as a chat author

- `PrincipalKind` gains `automation` (Postgres enum and `@maple/schema`).
- `AutomationDefinition` gets a `principalId` (unique, a `Principal` of kind `automation`). *My call:* a separate column rather than sharing the principal's id like `Member` and `Agent` do, because existing definitions already have ids. A migration creates a principal for every existing definition. A new definition creates its principal in the same transaction.
- The author's display name is the automation's current name. A renamed automation shows its new name on old messages, like a renamed agent.
- **Joining rooms.** An automation can post only in a room it has a `RoomMember` row for, like an agent. *My call:* saving an automation that posts to a room joins it to that room, and only if the person saving can read the room (`canReadRoom`) and has `create:message@self`. Otherwise save is refused with an issue on that step. The room's member list shows the automation. *My call:* saving a version that no longer posts to a room takes the automation out of that room, and so does deleting it once that exists. There is no "remove from room" for any member today, and this change doesn't add one: to stop an automation posting, turn it off or edit the step.
- **Who may post, and when it's checked (Jordan's decision).** Posting is an announcement, like a fire alarm or an audio page: it goes into a room without reading it. So:
  - At save, the person saving must be able to read the room (they have to see it to pick it) and hold `create:message@self`.
  - At every run, the runner checks again, against whoever saved the version being run, not the definition's creator. `AutomationVersion` has no author today, so it gains a nullable `createdById` (a `Principal`), written by every save; a version from before this change falls back to the definition's `createdById`. That person must still be a current member of the household and still hold `create:message@self`. Room access is *not* re-checked: an announcement may still reach a room its author has since left. If the check fails, the step fails with a clear reason in the run log, and nothing is posted.
  - This narrows a rule in `packages/prisma/CLAUDE.md` ("their automations keep running" after a person is removed): the automation still runs, but a post step fails. The doc is updated to say so.
  - The runner loads that person's roles and permissions for this, through `hasPermission` like everywhere else; it doesn't do that today.
  - Two things are the author's responsibility, not checked at each run. The message may tell everyone in the room something they couldn't look up themselves, such as the day's appointments, as it would if the author had typed it. And only the post is re-checked: reading the calendar is checked at save.
  - Different rule for later: a trigger that *reads* messages ("when someone posts `x`", change 3) must re-check room access at run time, because that is reading the room, not announcing into it.
- `canReadRoom`, `agentsToAnswer` and read markers already pick out `member` or `agent` by kind, so an automation is never asked to answer, and never counts as "seen by". A test pins each. Only a person's message can call an agent, so `@maple` in an appointment's title does nothing when an automation posts it.
- Chat shows an automation author with its own icon (a lightning bolt, the one the Automations nav uses), its name and an "Automation" tag.

### 4. Actions reach the household (`@maple/schema`, runner)

`ActionContext` gains `household`, a small interface the runner provides:

```
household: {
  householdId: string;
  timeZone: string | null;
  postMessage(roomId, data: { body, card? , clientId }): Promise<{ messageId }>;
  listAppointments(from: localDate, to: localDate): Promise<AppointmentSummary[]>;
}
```

The interface lives in `@maple/schema` so library actions stay free of Prisma and AWS. The runner (`apps/durable-functions`) implements it with `@maple/chat`'s `postMessage` (actor = the automation's principal) and a calendar read. *My call:* move the read the API uses (`listCalendar` in `apps/functions/src/calendar/calendar.ts`) into a shared server-side spot both can import, rather than duplicating the query. The builder picks the spot (a `@maple/calendar` server entry, or a new small package) to fit how `@maple/chat` does it.

The runner needs the datasets bucket (chat events live there) and its Lambda gets read/write on the chat prefix. This is an infra change in `@maple/infra`.

### 5. The two actions (`@maple/library`)

**Post a message** (`postMessage`, in a new `chat` library).
- Params: `room` (a room id, picked from the household's rooms in the builder), `text` (Markdown, the fallback and the whole message when there's no card), `card` (optional: the blocks, written in the builder).
- Run: fill, build the card, use `text` as `body`, and post. `clientId` is a UUID v5 of the step's `idempotencyKey`, so a retry is deduplicated by the chat fold.
- Output: `{ messageId }`.
- Permission: `create:message@self` (the author needs it to have the automation post for them).

**Get the day's appointments** (`getAppointments`, in the `calendar` library). *My call:* the library joins the shipped libraries with this action only; its "An appointment is confirmed" trigger stays out until change 2 emits it (`packages/library/CLAUDE.md`), so the picker never offers a trigger that can't fire.
- Params: `day`: `today` or `tomorrow` (*my call:* two choices now; a date offset can come with change 2).
- Run: the household's local day (from `timeZone`; fails if it's not set) and its confirmed and tentative appointments.
- Output: `{ date, count, items: { title, time, location, people }[] }`. `time` is pre-formatted (`9:00 AM`, `All day`) so a placeholder doesn't need formatting functions.
- Permission: `read:calendar@household`.

### 6. The builder (`apps/web`, `@maple/automations`)

- Each step shows its name, editable, and checks the name rules as you type.
- Text settings get an "Insert a result" menu: the trigger's fields and every earlier named step's output fields, from their schemas, labelled with the step's label (`Get the forecast › Summary`). Picking one inserts `{{forecast.summary}}`. Lists offer "Repeat for each…", which inserts an `#each` block.
- A card editor for "Post a message": add, remove and reorder blocks, one form per block type, every text field with the same insert menu.
- A preview of the card using the output schemas' example values is nice to have and left out unless it's cheap.
- The save check's issues appear on the step they name, as today.
- The plain logic (placeholder parsing, which results a step can see) goes in `@maple/automations` or `@maple/schema`, not the web app, per the last change.

## Constraints

- No `unknown` or `any` in new code; never add to `eslint-suppressions.json`.
- Placeholder parsing and filling are pure and live in `@maple/schema`, used by the builder, the API's save check and the runner alike.
- Chat events are stored for good: `card` is added, nothing changes shape. Old messages parse unchanged.
- The automation principal migration must run before the new runner reads `principalId`. Same rule as the `createdById` change: write both, read new, drop old later.
- The repo is open source: placeholder members only in fixtures and examples.

## Left to the builder

- The parser's implementation, as long as it is pure, has no dependencies beyond Zod, and the syntax above is all it accepts.
- Where the shared calendar read lives (section 4).
- The exact UI of the insert menu and card editor, within Chakra and the existing builder.
- How a step name is derived and made unique.
- Whether "nothing today" needs an answer in this change. My lean: no; `getAppointments` returns `count`, and a person can write "Appointments today: {{appointments.count}}" above the list.

## As built

Where the code differs from the design above, and from the plan. The code is in the pull requests stacked on this one:

- The reactor's role has `s3:PutObject` on the chat prefix only, not read and write: a post is a new file.
- A card block that fills to nothing (a heading, a text, a fact without a label or value) is left out, and a card with nothing left to show isn't posted, so a quiet day still posts its text.
- A message must be written to be saved, but may fill to nothing (an action's `filledParams`, which the runner checks in place of `params`). The card is then posted with a body made from its own words. With nothing in the card either, the step fails with "Nothing to post: the message came out empty".
- A blank line inside a value becomes a line with a no-break space in a Markdown setting, so the value stays in the list item or paragraph it was put in.
- "Today" counts from the event's time, not the clock, so a late or repeated run means the same day.
- `this` is a reserved step name, like `trigger`.
- A stored message whose card can't be read keeps its body and shows without the card.
- An automation joins its rooms when it is created. Leaving a room waits until automations can be edited or deleted.
- `listAppointments` takes one local date, and `getAppointments` also returns `dateLabel` and `summary`. `time` can also be "Time TBD" or "Continues".
- The calendar library ships with `getAppointments` only; its trigger stays out until something emits it.
- `HouseholdAccess.postMessage` takes the step's idempotency key, and the runner derives the `clientId` from it. `timeZone()` is a call, because it reads the database.
- A step that can't be filled, or whose post is refused, fails like any other failing step: the runner tries it three times over a few seconds first.
- `{{this}}` is the innermost `#each`'s item; an inner block can't reach the outer one's.
- A room is a UUID in the action's settings, so a placeholder there is refused at save. An automation can't choose its room while it runs.
