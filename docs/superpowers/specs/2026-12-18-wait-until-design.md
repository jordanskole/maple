# "Wait until" for automations

## Intent

An automation can pause for a fixed length of time (`wait`). Jordan wants it to pause until a time of day on chosen days: "Tuesday or Thursday at 5:00 PM". It comes before the calendar triggers, which are on hold.

## Goals

- A person picks days, a time and a time zone, as for "On a schedule". The run resumes at the next time that matches.
- Switching an automation off also stops its scheduled runs that are waiting.

## Not now

- A time from an earlier step ("1 hour before the appointment"), a fixed date, and approvals (`waitForCallback`).
- Showing when a waiting run will resume: the run log says "running since".

## Approaches

Lambda durable functions wait for a length of time, at most a year, and never until a moment.

- **Picked: work out the length in a saved step, then wait that long.** The clock is read once, so a replay waits for the same moment.
- Wake often and check the clock: survives a wrong estimate, but costs an invocation each time and gains nothing.
- One EventBridge schedule per waiting run: exact, but one more thing to create and clean up.

## How it works

- **`waitUntil`** ("Wait until") is a new action in the `core` library, done by the runner like `wait`. Its settings are the schedule trigger's: `time`, `days` (all by default) and `timeZone`.
- **The next match is strictly later than now.** Reached on Tuesday at 6:00 PM, "Tue, Thu at 5:00 PM" means Thursday. So the longest wait is about a week. A time the clock skips moves forward by the jump; one it repeats means the first.
- **Switched off while waiting.** After either kind of wait, the runner asks the database whether the automation is on. If not, the wait step fails with "Stopped: this automation was switched off while it was waiting", and nothing after it runs. One switched off and on again carries on. A run started by hand always carries on, because those work while an automation is off.
- **Each run waits by itself.** A daily automation that waits for Thursday has several runs resume together. The action's description says so.

## Order

Two pull requests, stacked: stopping waiting runs, then the new action.
