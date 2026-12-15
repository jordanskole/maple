# Day calendars: design

- **Date:** 2026-12-11
- **Status:** draft, revised 2026-12-12 (separate state per calendar, ids-only events, automation triggers, no outside publishing); awaiting Jordan's approval
- **Answers:** how maple models facts about days ("no school Friday", "half day, out 11:30") as their own thing, separate from appointments
- **Related:** `2026-12-11-calendar-event-schema-design.md` (appointments, the time zone, and what hearth is), `2026-12-12-calendar-publishing-design.md` (iCloud and Skylight, deferred), ADR 0004 (core store)

## Intent

Calendar apps flatten two different things into one: **events**, which occupy time ("holiday concert, 6pm"), and **facts about days**, which describe time ("Dec 18 is a half day"). "No School" ends up as a fake all-day event that nothing else understands, so nothing can react to it.

Dates are not a formula. The civil calendar is arithmetic (the Gregorian cycle repeats every 400 years, 146,097 days), but everything a family cares about sits on top of it and has to be enumerated: time zone rules, holidays, and above all institutional calendars. "No school on the 22nd" is not derivable from anything; someone published it. So a day calendar here is **rules plus a ledger of facts, resolved by a sieve**: generate the default from rules, then apply the facts that cover the day.

This spec makes day calendars first-class: a calendar answers "what is this day like here, for this member?", every answer cites the facts behind it, and a change to a day is an event automations can react to.

## Goals

- `Calendar`, `DayRule` and `DayFact` shapes in `@maple/schema` (`packages/schema/src/calendar/days.ts`).
- One resolution function, `dayStates(date, memberId, { asOf })`, that gives a separate answer for each of a member's calendars and says why (`because`). Cancelled soccer never changes school.
- Bitemporal facts: the dates a fact is **about** and when it was **recorded**, so "what did we believe about Friday as of Wednesday?" has an answer.
- An append-only ledger: facts are superseded or retracted, never edited.
- A `Calendar.Day.Changed` event when a member's resolved day changes on one of their calendars, so automations can ripple (flag appointments, skip reminders, ask who has the kids).
- "No school" and "half day" are day facts, never appointments.
- Recording a fact, and a day changing, can each trigger an automation.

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
- One merged "is today open?" answer across unrelated calendars.
- A fact without a citation (mail, review answer, or the member who said it in chat).
- Real family names, schools or districts in fixtures. Use the placeholder household.

## Concepts

- **Calendar:** a named source of day rules and facts with the members it applies to and, optionally, a parent calendar it inherits from (class → school → district). Examples: the district, one school, one class, a sports season, the household.
- **Day rule:** the default for a stretch of dates. "Mon–Fri, Sep 2 – Jun 12: open, 8:05–3:10." Versioned, because bell schedules change mid-year.
- **Day fact:** a dated patch on the default, with a source. "Mar 6: half day, ends 11:30 (newsletter, Feb 20)." Append-only.
- **Day state:** the resolved answer for one member, one calendar and one date, with the facts and rules that produced it.

Two dimensions are kept apart: whether the **institution** is open, and whether the **member** is attending. A snow day closes the school. A family trip or a sick day leaves the school open and the kid absent. Downstream they mean different things (the bus doesn't come vs. the bus comes without us).

## Design

### 1. Schema (`packages/schema/src/calendar/days.ts`)

```ts
import { z } from "zod";
import { MemberIdSchema } from "../identity/member.js";
import { DAYS } from "./weekdays.js"; // "mon" … "sun", moved from @maple/library so schedules and day rules share it
import { LocalDateSchema } from "./local-time.js";
import { TimeZoneSchema } from "./time-zone.js";

const LocalTimeSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);

export const CalendarSchema = z.object({
  id: z.uuid(),
  householdId: z.uuid(),
  name: z.string().min(1),                       // "District", "Placeholder Elementary", "Household"
  kind: z.enum(["institution", "activity", "household"]),
  /** The calendar this one inherits rules and facts from: a class's school, a school's district. No cycles. */
  parentId: z.uuid().nullable(),
  /** Members who belong here directly. List a kid on the most specific calendar only; its parents apply through `parentId`. */
  memberIds: z.array(MemberIdSchema),
  timeZone: TimeZoneSchema,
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
  /** Days in range not listed are "closed" for this rule. */
  weekdays: z.array(z.enum(DAYS)).min(1),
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
  /** Transaction time: when maple learned it. */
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
  calendarId: z.uuid(),
  open: z.boolean(),
  attending: z.boolean(),
  start: LocalTimeSchema.nullable(),
  end: LocalTimeSchema.nullable(),
  label: z.string().nullable(),
  /** True when the result differs from the rule's default. A fact that changes nothing does not count. */
  deviates: z.boolean(),
  because: z.object({ ruleIds: z.array(z.uuid()), factIds: z.array(z.uuid()) }),
});
```

A rule's `id` is its stable identity across versions; `(id, version)` is the row key, and `because` names a rule by `id` and `version`.

**Checks the shapes above leave out**, added as refinements when this is built: a fact on a `household` calendar has a `patch` with only `attending` and `label`; a rule's `validFrom` is on or before its `validTo`, and a fact's `from` on or before its `to`. A fact with `retracts: true` has an empty `patch` and at least one id in `supersedes`. If refinements read badly, make the retraction its own arm of a union.

### 2. Resolution: `dayStates(date, memberId, { asOf = now })`

Returns one `DayState` per calendar the member belongs to, so school and soccer each get their own answer. Deterministic and pure (inputs are loaded by the caller). "Recorded" below always means `recordedAt <= asOf`.

For each `institution` or `activity` calendar that lists the member:

1. **Chain:** the calendar and its parents, most general first: district, school, class. Nothing outside the chain can change this calendar's `open`, `start` or `end`.
2. **Base:** the most specific calendar in the chain with a recorded rule covering `date`, at its latest version. If the weekday is listed, the rule's `values` apply; if not, `{ open: false }`. With no covering rule and no covering fact, the calendar has nothing to say about that date and is left out (school in July). With a covering fact but no covering rule, the base is `{ open: false }` and the facts apply to it (a summer fair at the school).
3. **Facts:** every recorded fact in the chain that covers `date`, applies to the member (`memberIds` empty or containing them), and is not superseded or retracted by another recorded fact.
4. **Apply** them from general to specific, then by `recordedAt`, each patch overwriting only the fields it sets. **One exception:** a closure (`open: false`) from higher up the chain is undone only by a fact recorded after it. This morning's district snow day beats a school's make-up day announced in September.
5. **Hours:** when the result is closed, `start` and `end` are null.
6. **Attending** defaults to `open` unless a patch set it. Then apply the `household` calendars' facts for the member: a trip or a sick day sets `attending: false` on every calendar. They can set only `attending` and `label`. To miss one thing only, record the fact on that calendar, with the member in `memberIds`.
7. Return the state with `because` listing the rule and every applied fact, and `deviates` true when the result differs from the base.

**Example.** Tuesday, with soccer practice cancelled: school is `open: true`, 8:05–3:10; soccer is `open: false`, "Practice cancelled".

`asOf` is what makes it bitemporal: the same call with last Wednesday's timestamp returns what maple believed then. Nothing is overwritten, so every past answer can be replayed.

### 3. Storage and the change event

- `Calendar` and `DayRule` are config (database).
- `DayFact` rows are small, heavily linked and read constantly. They follow whatever `open-questions/data-store.md` decides for appointment versions (lean: SQL as the source, copied to Parquet nightly).
- `DayStateCache` is operational state: one row per (member, calendar, date) for a rolling window (default 60 days ahead), rebuildable at any time.

Recording a fact emits `Calendar.Fact.Recorded`. Recording a fact or a rule also makes the server-side calendar code recompute the cache for the affected members, calendars and dates, diff old vs new, and emit one `Calendar.Day.Changed` per change. Both are CloudEvents, and this is their `data`:

```ts
"Calendar.Fact.Recorded"  { factId, calendarId, from, to }
"Calendar.Day.Changed"    { calendarId, memberId, date, factId: uuid | null, ruleId: uuid | null } // what caused it
```

**No labels or day states in events.** The run log keeps a trigger's data for good, and "sick day" should not be in it. A consumer reads the day as it is now by id, and as it was by asking for `asOf` just before the cause was recorded.

Diffing the cache is the mechanism. It also means a fact that changes nothing (a duplicate newsletter) emits no `Calendar.Day.Changed`.

**Both are automation triggers**, in the `calendar` library (event spec, section 4). Like the appointment trigger, each joins `libraries` only in the change that first emits it:

| Trigger | Runs | Use it for |
| --- | --- | --- |
| `Calendar.Fact.Recorded` | Once per fact, even one that changes nothing | "When we learn something about a day" |
| `Calendar.Day.Changed` | Once per member, calendar and date that changed | "When a kid's day is different" |

They differ a lot in how often they fire. A ten-day break for two kids is one `Fact.Recorded` and up to twenty `Day.Changed`, so an automation that posts one message wants the first.

**Recording a fact is a trigger, not an action.** The function is `recordDayFact` (a `DayFact` without `id` and `recordedAt`), called by extraction, a review answer or the chat, and it needs `update:calendar@household`. It is not something an automation does, because an action's params are fixed when the automation is saved, and the run log would keep the mail excerpt.

### 4. Authority and review

The chain of parents settles which calendar wins. Authority settles which source to trust within one calendar, and when to ask:

- `official`: the district's published calendar or an emergency notice.
- `announced`: a school newsletter or teacher email.
- `household`: a parent said so in the chat.
- `extracted`: the model read it from mail and nobody confirmed it.

Rules:

- A new `extracted` fact that contradicts a surviving fact of equal or higher authority for the same dates does not enter the ledger. It becomes a `ReviewQuestion` (`kind: field_value`), and the answer records the winner as a `household` fact citing the review answer.
- A new fact from a higher authority supersedes lower ones on its own and lists them in `supersedes`.
- Everything else enters the ledger directly. Decision 1 is whether unconfirmed `extracted` facts enter at all.

### 5. Ripple: first automations on `Calendar.Day.Changed`

Listed so the event carries enough to support them. Built separately. They also need calendar events to start automations, and actions that can look up a day by id. Neither exists yet (event spec, section 4).

- **Flag affected appointments.** Appointments for that member on that date whose day went from open to closed (or not attending) get a chat card: "Snow day Monday. The concert is probably off. Keep it?" The appointment is not changed until someone answers.
- **Re-check tasks** due that day (forms due at school on a closed day).
- **Ask who has the kids** when a weekday flips to closed and both parents' calendars show work.
- **Skip** bus and morning-routine reminders for members not attending.

### 6. For later: what an extractor should send

No extractor runs in maple yet, and none is built here. hearth's emits appointments with `kind: no_school` or `half_day`. When it is ported, it should send a `DayFact` proposal instead (`authority: extracted`, the calendar chosen from the sender: a district address to the district calendar, a school address to that school's). The prompt's output schema gains a `dayFact` item type next to `appointment` and `task`. The event spec's `SchoolEventExtSchema.kind` leaves out those two values.

## Decisions for Jordan

Recommended answers are assumed in this draft. Approving the spec confirms them.

1. **Unconfirmed extracted facts.** (a) They enter the ledger at `extracted` authority and resolve like any other fact, with a review question only on contradiction (recommended: fast, and every answer is cited and replayable). (b) Nothing extracted enters until a parent confirms.
2. **Which calendar wins.** Recommended: class over school over district, through `parentId`, except that a newer closure from above always wins (section 2, step 4). Activities are separate and never affect school. Household facts change only attendance. This replaces the single order household > class > school > district > activity, which is what let soccer close school.
3. **Cache window.** Recommended: 60 days ahead, plus the whole of any span a new fact touches.

## Tests (`packages/schema`, pure)

- A rule alone: weekday in range is open with its hours; weekend is closed; out of range, with no fact, the calendar is left out.
- Out of the rule's range, a fact with `open: true` gives an open day with `deviates` true; a fact that sets only `label` gives a closed day with that label.
- A half-day fact patches only `end`.
- A multi-day break covers every day in range and only those.
- Inheritance: a school fact overrides the district rule; a class fact overrides a school fact on the same day; a district closure reaches every school and class under it.
- An older school fact with `open: true` does not undo a newer district closure; a newer one does.
- Unrelated calendars: cancelled soccer gives soccer closed and school open on the same date.
- A closed day has no start or end, even when a half-day fact also covers it.
- A household sick-day fact sets `attending: false` on every calendar and leaves `open: true`.
- Supersession and retraction: the retracted snow day resolves back to the rule's default.
- `asOf`: before the snow-day fact's `recordedAt` the day is open; after, closed.
- An extracted fact that contradicts an `official` one produces a review question, not a ledger row.
- Cache diff: a duplicate fact emits no `Calendar.Day.Changed`; a real change emits one per affected member, calendar and date. No event holds a label or a day state.
- `Calendar.Fact.Recorded` and `Calendar.Day.Changed` are registered as triggers. A duplicate fact still emits `Calendar.Fact.Recorded`.

## Predictions and observations (later; not slice one)

A day fact about a date still ahead of `now` is a prediction too. A snow day announced at 6:00 can be reversed at 7:00, and a "half day" can turn into a full closure. The ledger already handles revisions before the day (supersession, `asOf`); what it lacks is settling the day once it has passed.

- **Settlement:** a `DayOutcome` per (calendar, date), append-only and empirical: `{ calendarId, date, actual: DayValues, evidence: Citation[], recordedAt }`. Usually it is implied (nothing contradicted the prediction, so it held) and recorded only when something did, or when an automation confirms it ("school called at 10:00, closing at noon").
- **`dayStates` after the fact:** for a past date, an outcome, when present, is applied last, above every fact. `asOf` still replays what was believed beforehand.
- **Source reliability:** comparing each source's predictions (facts) against outcomes gives a hit rate per source. Over time that can adjust `authority` (a newsletter that is often wrong about half days stops outranking extraction) instead of authority being only a fixed label.

Same rule as the event spec: no evidence means no outcome, not a confirmed one.

## Later

- Publishing to iCloud and Skylight: `2026-12-12-calendar-publishing-design.md`.
- Hour-level patches (delayed start, early release by grade).
- Rules with `RRULE` for things weekday sets can't express (every other Friday off).
- Importing a district's published `.ics` or PDF calendar as `official` facts in bulk.
- Members' work calendars as `institution` calendars, so "who has the kids" can answer itself.

## Left to the builder

- Whether `dayStates` resolves a whole window in one pass (likely, for the cache) as well as one date.
- Table layout for `DayFact.memberIds` and `supersedes` (join tables vs arrays).
- Migrations follow the repo rule: add-only, compatible with the previous release.
