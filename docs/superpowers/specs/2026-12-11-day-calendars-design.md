# Day calendars: design

- **Date:** 2026-12-11
- **Status:** draft, awaiting Jordan's approval
- **Answers:** how maple models facts about days ("no school Friday", "half day, out 11:30") as their own thing, separate from appointments
- **Related:** `2026-12-11-calendar-event-schema-design.md` (appointments and the CalDAV writer), ADR 0004 (core store), hearth's extractor and review questions

## Intent

Calendar apps flatten two different things into one: **events**, which occupy time ("holiday concert, 6pm"), and **facts about days**, which describe time ("Dec 18 is a half day"). "No School" ends up as a fake all-day event that nothing else understands, so nothing can react to it.

Dates are not a formula. The civil calendar is arithmetic (the Gregorian cycle repeats every 400 years, 146,097 days), but everything a family cares about sits on top of it and has to be enumerated: time zone rules, holidays, and above all institutional calendars. "No school on the 22nd" is not derivable from anything; someone published it. So a day calendar here is **rules plus a ledger of facts, resolved by a sieve**: generate the default from rules, then apply the facts that cover the day.

This spec makes day calendars first-class: a calendar answers "what is this day like for this member?", every answer cites the facts behind it, and a change to a day is an event automations can react to.

## Goals

- `Calendar`, `DayRule` and `DayFact` shapes in `@maple/schema` (`packages/schema/src/calendar/days.ts`).
- One resolution function, `dayState(date, memberId, { asOf })`, that layers several calendars for a member and says why (`because`).
- Bitemporal facts: the dates a fact is **about** and when it was **recorded**, so "what did we believe about Friday as of Wednesday?" has an answer.
- An append-only ledger: facts are superseded or retracted, never edited.
- A `Calendar.Day.Changed` event when a member's resolved day changes, so automations can ripple (flag appointments, skip reminders, ask who has the kids).
- hearth's `no_school` and `half_day` appointment kinds become day facts.
- Days that differ from the default can still be published to iCloud/Skylight as all-day events, through the writer in the event spec.

## Non-goals (this pass)

- Full `RRULE` for day rules. Weekday sets plus date ranges cover school years, sports seasons and work schedules.
- Non-Gregorian calendar systems, public holiday feeds, or school-district APIs.
- Hour-level facts beyond a day's start and end (e.g. a period-by-period bell schedule).
- The ripple automations themselves. This spec defines the event they trigger on and lists the first candidates.
- A UI for editing calendars. Facts arrive from extraction, review answers and the chat.

## Anti-goals

- Modelling "no school" or "half day" as appointments.
- Editing or deleting a recorded fact.
- Automations that change appointments on their own because a day changed. A changed day flags and asks; people decide.
- A fact without a citation (mail, review answer, or the member who said it in chat).
- Real family names, schools or districts in fixtures. Use the placeholder household.

## Concepts

- **Calendar:** a named source of day rules and facts with a scope (the members it applies to) and a precedence. Examples: the district, one school, one class, a sports season, the household.
- **Day rule:** the default for a stretch of dates. "Mon–Fri, Sep 2 – Jun 12: open, 8:05–3:10." Versioned, because bell schedules change mid-year.
- **Day fact:** a dated patch on the default, with a source. "Mar 6: half day, ends 11:30 (newsletter, Feb 20)." Append-only.
- **Day state:** the resolved answer for one member and one date, with the facts and rules that produced it.

Two dimensions are kept apart: whether the **institution** is open, and whether the **member** is attending. A snow day closes the school. A family trip or a sick day leaves the school open and the kid absent. Downstream they mean different things (the bus doesn't come vs. the bus comes without us).

## Design

### 1. Schema (`packages/schema/src/calendar/days.ts`)

```ts
import { z } from "zod";
import { MemberIdSchema } from "../identity/member.js";
import { LocalDateSchema, TimeZoneSchema } from "./event.js";

const LocalTimeSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);

export const CalendarSchema = z.object({
  id: z.uuid(),
  householdId: z.uuid(),
  name: z.string().min(1),                       // "District", "Placeholder Elementary", "Household"
  kind: z.enum(["institution", "activity", "household"]),
  /** Members this calendar applies to. */
  memberIds: z.array(MemberIdSchema),
  timeZone: TimeZoneSchema,
  /** Higher wins when calendars disagree. Specific beats general: class > school > district. */
  precedence: z.number().int(),
});

/** The fields a rule sets and a fact patches. Every field optional in a patch. */
export const DayValuesSchema = z.object({
  open: z.boolean(),
  start: LocalTimeSchema.nullable(),
  end: LocalTimeSchema.nullable(),
  /** Defaults to `open`. A household fact sets it false for a trip or a sick day. */
  attending: z.boolean().optional(),
  /** Short human label for the deviation: "Half day", "Snow day", "Winter break". */
  label: z.string().nullable(),
});
export const DayPatchSchema = DayValuesSchema.partial();

export const DayRuleSchema = z.object({
  id: z.uuid(),
  calendarId: z.uuid(),
  version: z.number().int().positive(),
  validFrom: LocalDateSchema,
  validTo: LocalDateSchema,
  /** ISO weekdays, 1 = Monday. Days in range not listed are "closed" for this rule. */
  weekdays: z.array(z.number().int().min(1).max(7)).min(1),
  values: DayValuesSchema,
  recordedAt: z.iso.datetime(),
});

export const DayFactSchema = z.object({
  id: z.uuid(),
  calendarId: z.uuid(),
  /** Valid time: the dates the fact is about (inclusive). */
  from: LocalDateSchema,
  to: LocalDateSchema,
  /** Narrows the fact to some of the calendar's members (a sick day). Empty = all. */
  memberIds: z.array(MemberIdSchema),
  patch: DayPatchSchema,
  /** How much weight the source carries when facts disagree (see section 4). */
  authority: z.enum(["official", "announced", "household", "extracted"]),
  /** Transaction time: when hearth learned it. */
  recordedAt: z.iso.datetime(),
  /** Earlier facts this one replaces. A retraction is a fact with an empty patch and `retracts: true`. */
  supersedes: z.array(z.uuid()),
  retracts: z.boolean(),
  /** "Says who": exactly one origin. */
  citation: z.discriminatedUnion("origin", [
    z.object({ origin: z.literal("email"), emailId: z.uuid(), excerpt: z.string() }),
    z.object({ origin: z.literal("reviewAnswer"), reviewAnswerId: z.uuid() }),
    z.object({ origin: z.literal("member"), memberId: MemberIdSchema, messageId: z.uuid().nullable() }),
  ]),
});

export const DayStateSchema = z.object({
  date: LocalDateSchema,
  memberId: MemberIdSchema,
  open: z.boolean(),
  attending: z.boolean(),
  start: LocalTimeSchema.nullable(),
  end: LocalTimeSchema.nullable(),
  label: z.string().nullable(),
  /** True when any fact changed the rule's default. Only these are published. */
  deviates: z.boolean(),
  because: z.object({ ruleIds: z.array(z.uuid()), factIds: z.array(z.uuid()) }),
});
```

### 2. Resolution: `dayState(date, memberId, { asOf = now })`

A sieve over one date, deterministic and pure (inputs are loaded by the caller):

1. **Calendars:** those whose `memberIds` include the member, sorted by `precedence` ascending.
2. **Base:** for each calendar, the latest rule version with `recordedAt <= asOf` whose range covers `date`. If `date`'s weekday is listed, its `values` apply; if not, `{ open: false }`. The base comes from the highest-precedence calendar that has a covering rule. No covering rule anywhere = `{ open: false, attending: false }` (an ordinary day off).
3. **Facts:** every fact in those calendars with `recordedAt <= asOf`, covering `date`, applying to the member (`memberIds` empty or containing them), and not superseded or retracted by another fact with `recordedAt <= asOf`.
4. **Apply** surviving facts in order of (`calendar.precedence`, `recordedAt`), each patch overwriting only the fields it sets. Later and more specific wins.
5. **Attending** defaults to `open` unless a patch set it.
6. Return the state with `because` listing the rule and every applied fact, and `deviates = factIds.length > 0`.

`asOf` is what makes it bitemporal: the same call with last Wednesday's timestamp returns what hearth believed then. Nothing is overwritten, so every past answer can be replayed.

### 3. Storage and the change event

- `Calendar` and `DayRule` are config (database).
- `DayFact` rows are small, heavily linked and read constantly. They follow whatever `open-questions/data-store.md` decides for appointment versions (lean: SQL as the source, copied to Parquet nightly).
- `DayStateCache` is operational state: one row per (member, date) for a rolling window (default 60 days ahead), rebuildable at any time.

When a fact or rule is recorded, the box recomputes the cache for the affected members and dates, diffs old vs new, and emits one event per changed (member, date):

```ts
"Calendar.Fact.Recorded"  { factId, calendarId, from, to }
"Calendar.Day.Changed"    { memberId, date, before: DayState, after: DayState }
```

Diffing the cache is the mechanism. It also means a fact that changes nothing (a duplicate newsletter) emits nothing.

New action: `recordDayFact` (params: a `DayFact` without `id` and `recordedAt`).

### 4. Authority and review

Precedence settles which calendar wins. Authority settles which source to trust within one calendar, and when to ask:

- `official`: the district's published calendar or an emergency notice.
- `announced`: a school newsletter or teacher email.
- `household`: a parent said so in the chat.
- `extracted`: the model read it from mail and nobody confirmed it.

Rules:

- A new `extracted` fact that contradicts a surviving fact of equal or higher authority for the same dates does not enter the ledger. It becomes a `ReviewQuestion` (`kind: field_value`), and the answer records the winner as a `household` fact citing the review answer.
- A new fact from a higher authority supersedes lower ones on its own and lists them in `supersedes`.
- Everything else enters the ledger directly. Decision 1 is whether unconfirmed `extracted` facts enter at all.

### 5. Ripple: first automations on `Calendar.Day.Changed`

Listed so the event carries enough to support them. Built separately.

- **Flag affected appointments.** Appointments for that member on that date whose day went from open to closed (or not attending) get a chat card: "Snow day Monday. The concert is probably off. Keep it on the calendar?" The appointment is not changed until someone answers.
- **Re-check tasks** due that day (forms due at school on a closed day).
- **Ask who has the kids** when a weekday flips to closed and both parents' calendars show work.
- **Skip** bus and morning-routine reminders for members not attending.

### 6. Publishing to iCloud and Skylight

Only deviating days are published, per calendar (not per member), as all-day events through the event spec's writer:

- `UID`: `day-<calendarId>-<date>@maple`. Stable per day, so a changed fact updates the same event.
- `SUMMARY`: `<calendar name>: <label>` ("Placeholder Elementary: Half day, out 11:30").
- A day that stops deviating (the snow day is retracted) is written with `STATUS:CANCELLED`.
- Consecutive days with the same label may be merged into one event ("Winter break, Dec 22 – Jan 2"). The `UID` then uses the first date.

The flattening into events happens only at this edge. Inside maple, a half day stays a fact about a day.

### 7. Changes to extraction

hearth's extractor today emits appointments with `kind: no_school` or `half_day`. With this spec it emits a `DayFact` proposal instead (`authority: extracted`, the calendar chosen from the sender: a district address to the district calendar, a school address to that school's). The prompt's output schema gains a `dayFact` item type next to `appointment` and `task`. The event spec's `SchoolEventExtSchema.kind` drops those two values.

## Decisions for Jordan

1. **Unconfirmed extracted facts.** (a) They enter the ledger at `extracted` authority and resolve like any other fact, with a review question only on contradiction (recommended: fast, and every answer is cited and replayable). (b) Nothing extracted enters until a parent confirms.
2. **Default precedence.** Recommended: household > class > school > district > activity. Household facts are mostly about attendance, so in practice this orders the institutions by specificity.
3. **Cache window.** Recommended: 60 days ahead, plus the whole of any span a new fact touches.
4. **Where published day facts go.** (a) The family iCloud calendar, alongside appointments. (b) A separate "School days" calendar people can hide (recommended: Skylight can color it differently and it doesn't crowd appointments). (c) Not published.

## Tests (`packages/schema`, pure)

- A rule alone: weekday in range is open with its hours; weekend is closed; out of range is an ordinary day off.
- A half-day fact patches only `end`.
- A multi-day break covers every day in range and only those.
- Two calendars: a school fact overrides the district rule; a class fact overrides a school fact on the same day.
- A household sick-day fact sets `attending: false` and leaves `open: true`.
- Supersession and retraction: the retracted snow day resolves back to the rule's default.
- `asOf`: before the snow-day fact's `recordedAt` the day is open; after, closed.
- An extracted fact that contradicts an `official` one produces a review question, not a ledger row.
- Cache diff: a duplicate fact emits no `Calendar.Day.Changed`; a real change emits one per affected member and date.
- Publishing: consecutive same-label days merge; a retracted deviation writes `STATUS:CANCELLED`.

## Predictions and observations (later; not slice one)

A day fact about a date still ahead of `now` is a prediction too. A snow day announced at 6:00 can be reversed at 7:00, and a "half day" can turn into a full closure. The ledger already handles revisions before the day (supersession, `asOf`); what it lacks is settling the day once it has passed.

- **Settlement:** a `DayOutcome` per (calendar, date), append-only and empirical: `{ calendarId, date, actual: DayValues, evidence: Citation[], recordedAt }`. Usually it is implied (nothing contradicted the prediction, so it held) and recorded only when something did, or when an automation confirms it ("school called at 10:00, closing at noon").
- **`dayState` after the fact:** for a past date, an outcome, when present, is applied last, above every fact. `asOf` still replays what was believed beforehand.
- **Source reliability:** comparing each source's predictions (facts) against outcomes gives a hit rate per source. Over time that can adjust `authority` (a newsletter that is often wrong about half days stops outranking extraction) instead of authority being only a fixed label.

Same rule as the event spec: no evidence means no outcome, not a confirmed one.

## Later

- Hour-level patches (delayed start, early release by grade).
- Rules with `RRULE` for things weekday sets can't express (every other Friday off).
- Importing a district's published `.ics` or PDF calendar as `official` facts in bulk.
- Members' work calendars as `institution` calendars, so "who has the kids" can answer itself.

## Left to the builder

- Whether `dayState` resolves a whole window in one pass (likely, for the cache) as well as one date.
- Table layout for `DayFact.memberIds` and `supersedes` (join tables vs arrays).
- Migrations follow the repo rule: add-only, compatible with the previous release.
